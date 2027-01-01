import type {
  CreateRoomPayload,
  JoinRoomPayload,
  PlayerActionPayload,
  RebuyPayload,
  ReconnectPayload,
  RoomAuthResponse,
  RoomConfig,
  RoomStateView,
  VoiceClipEvent,
  VoiceSendPayload,
} from '@shared/types';
import { secureRandomInt } from '@engine/deck';
import { PokerTableEngine } from '@engine/gameEngine';
import { MqttWsClient } from './mqttClient';
import type { HostStatusInfo, RoomTransport, SimpleAck } from './types';

const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const TOPIC_PREFIX = 'joker-holdem-2026-v1';
const AUTO_NEXT_HAND_MS = 15000;
const AUTO_RUNOUT_STEP_MS = 1100;
const GUEST_HEARTBEAT_MS = 12000;
const GUEST_OFFLINE_TIMEOUT_MS = 50000;
const HOST_HEARTBEAT_MS = 6000;
const HOST_SILENCE_PROBE_MS = 28000;
const HOST_PROBE_TIMEOUT_MS = 10000;

export interface RelayBrokerConfig {
  id: number;
  name: string;
  url: string;
  username?: string;
  password?: string;
  /** Optional head-start delay (ms) during host parallel race so preferred high-bandwidth nodes win first */
  raceDelayMs?: number;
}

/**
 * Multi-provider public WSS MQTT broker pool (verified live over China & global routes):
 * - 0: EMQX Public Cluster (port 8084)
 * - 1: HiveMQ Public Dashboard Cluster (port 8884, high reliability & large payload support)
 * - 2: Shiftr Public Cloud (standard HTTPS port 443, firewall-friendly fallback)
 *
 * The first character of the 6-char room code encodes `brokerIndex = charIdx % RELAY_BROKERS.length`
 * so guests automatically route to the exact broker the host won — even when typing the room code manually!
 */
export const RELAY_BROKERS: readonly RelayBrokerConfig[] = [
  {
    id: 0,
    name: 'EMQX',
    url: 'wss://broker.emqx.io:8084/mqtt',
    raceDelayMs: 0,
  },
  {
    id: 1,
    name: 'HiveMQ',
    url: 'wss://mqtt-dashboard.com:8884/mqtt',
    raceDelayMs: 0,
  },
  {
    id: 2,
    name: 'Shiftr-443',
    url: 'wss://public.cloud.shiftr.io:443/',
    username: 'public',
    password: 'public',
    raceDelayMs: 650,
  },
];

export const DEFAULT_MQTT_BROKER_URL = RELAY_BROKERS[0].url;

type WireMessage =
  | { type: 'req'; reqId: string; clientId: string; event: string; payload?: unknown }
  | { type: 'ack'; reqId: string; res: unknown }
  | { type: 'state'; state: RoomStateView }
  | { type: 'heartbeat'; clientId: string }
  | { type: 'probe_host'; clientId: string; ts: number }
  | { type: 'host_ping'; ts: number }
  | { type: 'host_closed'; reason: string }
  | { type: 'voice'; clip: VoiceClipEvent };

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateRoomCodeForBroker(brokerIndex: number): string {
  const count = RELAY_BROKERS.length;
  const safeIdx = ((brokerIndex % count) + count) % count;
  const firstCharCandidates: string[] = [];
  for (let i = 0; i < ROOM_CODE_CHARS.length; i++) {
    if (i % count === safeIdx) {
      firstCharCandidates.push(ROOM_CODE_CHARS[i]);
    }
  }
  let code = firstCharCandidates[secureRandomInt(firstCharCandidates.length)];
  for (let i = 1; i < 6; i++) {
    code += ROOM_CODE_CHARS[secureRandomInt(ROOM_CODE_CHARS.length)];
  }
  return code;
}

export function decodeBrokerFromRoomCode(roomCode: string): RelayBrokerConfig {
  const upper = (roomCode ?? '').trim().toUpperCase();
  if (upper.length > 0) {
    const idx = ROOM_CODE_CHARS.indexOf(upper[0]);
    if (idx >= 0) {
      return RELAY_BROKERS[idx % RELAY_BROKERS.length];
    }
  }
  return RELAY_BROKERS[0];
}

function hostTopic(roomCode: string): string {
  return `${TOPIC_PREFIX}/${roomCode.toUpperCase()}/host`;
}

function clientTopic(roomCode: string, clientId: string): string {
  return `${TOPIC_PREFIX}/${roomCode.toUpperCase()}/c/${clientId}`;
}

function broadcastTopic(roomCode: string): string {
  return `${TOPIC_PREFIX}/${roomCode.toUpperCase()}/b`;
}

export class RelayRoomTransport implements RoomTransport {
  public readonly mode = 'p2p' as const;
  private readonly customBrokerUrl?: string;

  private stateListeners = new Set<(state: RoomStateView) => void>();
  private reconnectListeners = new Set<() => void>();
  private hostStatusListeners = new Set<(status: HostStatusInfo) => void>();
  private voiceClipListeners = new Set<(clip: VoiceClipEvent) => void>();

  private role: 'idle' | 'host' | 'guest' = 'idle';
  private mqtt: MqttWsClient | null = null;
  private myClientId = `jkr_${randomHex(6)}`;
  private activeRoomCode: string | null = null;

  // Host state
  private engine: PokerTableEngine | null = null;
  private hostPlayerId: string | null = null;
  private clientToPlayer = new Map<string, string>();
  private playerToClient = new Map<string, string>();
  private clientLastSeen = new Map<string, number>();
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private turnDeadline: number | null = null;
  private runoutTimer: ReturnType<typeof setTimeout> | null = null;
  private nextHandTimer: ReturnType<typeof setTimeout> | null = null;
  private autoNextHandAt: number | null = null;
  private presenceSweepTimer: ReturnType<typeof setInterval> | null = null;
  private hostPingTimer: ReturnType<typeof setInterval> | null = null;

  // Guest state
  private pendingAcks = new Map<string, (res: unknown) => void>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private hostWatchdogTimer: ReturnType<typeof setInterval> | null = null;
  private probeTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private broadcastFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastHostSeenAt = 0;
  private hostMarkedOffline = false;
  private hostExplicitlyClosed = false;
  private probeInFlight = false;
  private guestSessionToken: string | null = null;

  private beforeUnloadHandler = (e: BeforeUnloadEvent) => {
    if (this.role === 'host' && this.engine && this.engine.phase !== 'finished') {
      e.preventDefault();
      e.returnValue = '你是当前房主，关闭页面会导致房间解散，确定离开吗？';
    }
  };

  // When host or guest returns to foreground on mobile, wake connection & sync immediately!
  // IMPORTANT: Do NOT broadcast host_closed on pagehide — mobile browsers fire pagehide
  // whenever the user switches apps or locks screen temporarily!
  private visibilityHandler = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
    this.mqtt?.ensureAlive();
    if (this.role === 'host' && this.activeRoomCode && this.mqtt?.connected) {
      this.mqtt.publish(
        broadcastTopic(this.activeRoomCode),
        JSON.stringify({ type: 'host_ping', ts: Date.now() } satisfies WireMessage)
      );
      this.broadcastHostState();
    } else if (this.role === 'guest' && !this.hostExplicitlyClosed) {
      // Refresh grace window when returning from background so we probe instead of false-alarming
      this.lastHostSeenAt = Date.now();
      this.probeHostLiveness();
    }
  };

  constructor(customBrokerUrl?: string) {
    this.customBrokerUrl = customBrokerUrl;
  }

  public onState(listener: (state: RoomStateView) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  public onReconnectNeeded(listener: () => void): () => void {
    this.reconnectListeners.add(listener);
    queueMicrotask(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  public onHostStatus(listener: (status: HostStatusInfo) => void): () => void {
    this.hostStatusListeners.add(listener);
    return () => {
      this.hostStatusListeners.delete(listener);
    };
  }

  private emitHostStatus(status: HostStatusInfo): void {
    for (const fn of this.hostStatusListeners) {
      fn(status);
    }
  }

  public onVoiceClip(listener: (clip: VoiceClipEvent) => void): () => void {
    this.voiceClipListeners.add(listener);
    return () => {
      this.voiceClipListeners.delete(listener);
    };
  }

  private emitVoiceClip(clip: VoiceClipEvent): void {
    for (const fn of this.voiceClipListeners) {
      fn(clip);
    }
  }

  private broadcastVoiceClipFromHost(clip: VoiceClipEvent): void {
    this.emitVoiceClip(clip);
    if (this.activeRoomCode && this.mqtt?.connected) {
      this.mqtt.publish(
        broadcastTopic(this.activeRoomCode),
        JSON.stringify({ type: 'voice', clip } satisfies WireMessage)
      );
    }
  }

  private emitLocalState(state: RoomStateView): void {
    for (const fn of this.stateListeners) {
      fn(state);
    }
  }

  private clearAllTimers(): void {
    if (this.turnTimer !== null) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.turnDeadline = null;
    if (this.runoutTimer !== null) {
      clearTimeout(this.runoutTimer);
      this.runoutTimer = null;
    }
    if (this.nextHandTimer !== null) {
      clearTimeout(this.nextHandTimer);
      this.nextHandTimer = null;
    }
    this.autoNextHandAt = null;
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.presenceSweepTimer !== null) {
      clearInterval(this.presenceSweepTimer);
      this.presenceSweepTimer = null;
    }
    if (this.hostPingTimer !== null) {
      clearInterval(this.hostPingTimer);
      this.hostPingTimer = null;
    }
    if (this.hostWatchdogTimer !== null) {
      clearInterval(this.hostWatchdogTimer);
      this.hostWatchdogTimer = null;
    }
    if (this.probeTimeoutTimer !== null) {
      clearTimeout(this.probeTimeoutTimer);
      this.probeTimeoutTimer = null;
    }
    if (this.broadcastFlushTimer !== null) {
      clearTimeout(this.broadcastFlushTimer);
      this.broadcastFlushTimer = null;
    }
  }

  private clearTurnTimer(): void {
    if (this.turnTimer !== null) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.turnDeadline = null;
  }

  private clearNextHandTimer(): void {
    if (this.nextHandTimer !== null) {
      clearTimeout(this.nextHandTimer);
      this.nextHandTimer = null;
    }
    this.autoNextHandAt = null;
  }

  private teardown(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', this.beforeUnloadHandler);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.clearAllTimers();
    this.hostMarkedOffline = false;
    this.hostExplicitlyClosed = false;
    this.probeInFlight = false;
    this.lastHostSeenAt = 0;

    for (const resolve of this.pendingAcks.values()) {
      resolve({ ok: false, error: '连接已断开' });
    }
    this.pendingAcks.clear();

    if (this.mqtt) {
      this.mqtt.close();
      this.mqtt = null;
    }

    this.clientToPlayer.clear();
    this.playerToClient.clear();
    this.clientLastSeen.clear();
    this.engine = null;
    this.hostPlayerId = null;
    this.activeRoomCode = null;
    this.guestSessionToken = null;
    this.role = 'idle';
  }

  private broadcastHostState(): void {
    if (!this.engine || !this.hostPlayerId || !this.activeRoomCode) return;

    const extras = {
      turnDeadline: this.turnDeadline,
      autoNextHandAt: this.autoNextHandAt,
    };

    // Update host UI immediately
    this.emitLocalState(this.engine.getStateViewForPlayer(this.hostPlayerId, extras));

    // Coalesce rapid state mutations and pace guest publishes slightly so 6-9 player
    // rooms never burst-flood the public MQTT broker in a single tick.
    if (!this.mqtt?.connected) return;
    if (this.broadcastFlushTimer !== null) {
      clearTimeout(this.broadcastFlushTimer);
    }
    this.broadcastFlushTimer = setTimeout(() => {
      this.broadcastFlushTimer = null;
      if (!this.engine || !this.activeRoomCode || !this.mqtt?.connected) return;
      const liveExtras = {
        turnDeadline: this.turnDeadline,
        autoNextHandAt: this.autoNextHandAt,
      };
      const entries = Array.from(this.playerToClient.entries());
      entries.forEach(([playerId, clientId], idx) => {
        const sendOne = () => {
          if (!this.engine || !this.activeRoomCode || !this.mqtt?.connected) return;
          const fullView = this.engine.getStateViewForPlayer(playerId, liveExtras);
          // Keep wire payload lean for multi-player rooms
          const compactView: RoomStateView = {
            ...fullView,
            logs: fullView.logs.slice(-24),
            chatMessages: fullView.chatMessages.slice(-30),
          };
          this.mqtt.publish(
            clientTopic(this.activeRoomCode, clientId),
            JSON.stringify({ type: 'state', state: compactView } satisfies WireMessage)
          );
        };
        if (idx === 0) sendOne();
        else setTimeout(sendOne, idx * 25);
      });
    }, 20);
  }

  private syncHostAutomation(): void {
    const engine = this.engine;
    if (!engine) return;

    if (engine.phase === 'playing' && engine.autoRunoutPending) {
      this.clearTurnTimer();
      this.clearNextHandTimer();
      if (this.runoutTimer === null) {
        this.runoutTimer = setTimeout(() => {
          this.runoutTimer = null;
          if (!this.engine) return;
          this.engine.stepAutoRunout();
          this.syncHostAutomation();
          this.broadcastHostState();
        }, AUTO_RUNOUT_STEP_MS);
      }
      return;
    }

    if (engine.phase === 'playing' && engine.turnPlayerId) {
      this.clearNextHandTimer();
      this.clearTurnTimer();
      const timeoutSec = engine.config.turnTimeoutSec;
      if (timeoutSec > 0) {
        const expectedTurnId = engine.turnPlayerId;
        const expectedHand = engine.handNumber;
        this.turnDeadline = Date.now() + timeoutSec * 1000;
        this.turnTimer = setTimeout(() => {
          this.turnTimer = null;
          this.turnDeadline = null;
          if (
            this.engine &&
            this.engine.phase === 'playing' &&
            this.engine.handNumber === expectedHand &&
            this.engine.turnPlayerId === expectedTurnId
          ) {
            const p = this.engine.players.get(expectedTurnId);
            if (p) {
              this.engine.addLog(`${p.nickname} 行动超时，系统自动处理`, 'system');
            }
            this.engine.performTimeoutAction(expectedTurnId);
            this.syncHostAutomation();
            this.broadcastHostState();
          }
        }, timeoutSec * 1000);
      }
      return;
    }

    if (engine.phase === 'hand_result') {
      this.clearTurnTimer();
      if (this.nextHandTimer === null) {
        this.autoNextHandAt = Date.now() + AUTO_NEXT_HAND_MS;
        this.nextHandTimer = setTimeout(() => {
          this.nextHandTimer = null;
          this.autoNextHandAt = null;
          if (this.engine && this.engine.phase === 'hand_result') {
            this.engine.startNextHand();
            this.syncHostAutomation();
            this.broadcastHostState();
          }
        }, AUTO_NEXT_HAND_MS);
      }
      return;
    }

    this.clearTurnTimer();
    this.clearNextHandTimer();
    if (this.runoutTimer !== null) {
      clearTimeout(this.runoutTimer);
      this.runoutTimer = null;
    }
  }

  private bindGuestClient(clientId: string, playerId: string): void {
    const prevClient = this.playerToClient.get(playerId);
    if (prevClient && prevClient !== clientId) {
      this.clientToPlayer.delete(prevClient);
      this.clientLastSeen.delete(prevClient);
    }
    this.clientToPlayer.set(clientId, playerId);
    this.playerToClient.set(playerId, clientId);
    this.clientLastSeen.set(clientId, Date.now());

    const player = this.engine?.players.get(playerId);
    if (player) {
      player.connected = true;
    }
  }

  private handleHostWireMessage(rawPayload: string): void {
    let msg: WireMessage;
    try {
      msg = JSON.parse(rawPayload) as WireMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'heartbeat') {
      this.clientLastSeen.set(msg.clientId, Date.now());
      const pid = this.clientToPlayer.get(msg.clientId);
      if (pid) {
        const p = this.engine?.players.get(pid);
        if (p && !p.connected) {
          p.connected = true;
          this.broadcastHostState();
        }
      }
      return;
    }

    if (msg.type === 'probe_host') {
      this.clientLastSeen.set(msg.clientId, Date.now());
      if (this.activeRoomCode && this.mqtt?.connected) {
        this.mqtt.publish(
          clientTopic(this.activeRoomCode, msg.clientId),
          JSON.stringify({ type: 'host_ping', ts: Date.now() } satisfies WireMessage)
        );
        // Also send fresh state if this player is already known
        const pid = this.clientToPlayer.get(msg.clientId);
        if (pid && this.engine) {
          const fullView = this.engine.getStateViewForPlayer(pid, {
            turnDeadline: this.turnDeadline,
            autoNextHandAt: this.autoNextHandAt,
          });
          this.mqtt.publish(
            clientTopic(this.activeRoomCode, msg.clientId),
            JSON.stringify({
              type: 'state',
              state: {
                ...fullView,
                logs: fullView.logs.slice(-24),
                chatMessages: fullView.chatMessages.slice(-30),
              },
            } satisfies WireMessage)
          );
        }
      }
      return;
    }

    if (msg.type !== 'req' || !this.activeRoomCode) return;
    this.clientLastSeen.set(msg.clientId, Date.now());

    const reply = (res: unknown) => {
      if (!this.activeRoomCode || !this.mqtt?.connected) return;
      this.mqtt.publish(
        clientTopic(this.activeRoomCode, msg.clientId),
        JSON.stringify({ type: 'ack', reqId: msg.reqId, res } satisfies WireMessage)
      );
    };

    const engine = this.engine;
    if (!engine) {
      reply({ ok: false, error: '房间未就绪' });
      return;
    }

    switch (msg.event) {
      case 'room:join': {
        const payload = msg.payload as JoinRoomPayload;
        if (payload?.sessionToken) {
          const existing = Array.from(engine.players.values()).find(
            (p) => p.token === payload.sessionToken
          );
          if (existing) {
            this.bindGuestClient(msg.clientId, existing.id);
            reply({
              ok: true,
              roomCode: engine.roomCode,
              playerId: existing.id,
              sessionToken: existing.token,
            } satisfies RoomAuthResponse);
            this.broadcastHostState();
            return;
          }
        }

        const nickname = (payload?.nickname ?? '').trim();
        if (!nickname) {
          reply({ ok: false, error: '请输入你的昵称' });
          return;
        }

        const playerId = randomHex(8);
        const sessionToken = randomHex(16);
        engine.addPlayer({
          id: playerId,
          token: sessionToken,
          nickname,
          avatar: payload.avatar || '🐼',
          isHost: false,
        });
        this.bindGuestClient(msg.clientId, playerId);
        reply({
          ok: true,
          roomCode: engine.roomCode,
          playerId,
          sessionToken,
        } satisfies RoomAuthResponse);
        this.broadcastHostState();
        return;
      }

      case 'room:reconnect': {
        const payload = msg.payload as ReconnectPayload;
        const existing = Array.from(engine.players.values()).find(
          (p) => p.token === payload?.sessionToken
        );
        if (!existing) {
          reply({ ok: false, error: '未找到历史会话，请重新输入昵称加入' });
          return;
        }
        this.bindGuestClient(msg.clientId, existing.id);
        reply({
          ok: true,
          roomCode: engine.roomCode,
          playerId: existing.id,
          sessionToken: existing.token,
        } satisfies RoomAuthResponse);
        this.broadcastHostState();
        return;
      }

      case 'game:action': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false, error: '未加入房间' });
        const payload = msg.payload as PlayerActionPayload;
        const res = engine.performAction(pid, payload.action, payload.amount);
        reply(res);
        if (res.ok) {
          this.syncHostAutomation();
          this.broadcastHostState();
        }
        return;
      }

      case 'room:sit': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false, error: '未加入房间' });
        const res = engine.requestSeat(pid, msg.payload as number | undefined);
        reply(res);
        if (res.ok) this.broadcastHostState();
        return;
      }

      case 'room:stand': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false, error: '未加入房间' });
        const res = engine.standUpToSpectate(pid);
        reply(res);
        if (res.ok) this.broadcastHostState();
        return;
      }

      case 'room:show_cards': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false });
        const ok = engine.showFoldWinnerCards(pid);
        reply({ ok });
        if (ok) this.broadcastHostState();
        return;
      }

      case 'room:chat': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false, error: '未加入房间' });
        const res = engine.addChatMessage(pid, String(msg.payload ?? ''));
        reply(res);
        if (res.ok) this.broadcastHostState();
        return;
      }

      case 'room:voice': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (!pid) return reply({ ok: false, error: '未加入房间' });
        const payload = msg.payload as VoiceSendPayload;
        const res = engine.addVoiceMessage(
          pid,
          payload?.audioDataUrl ?? '',
          payload?.durationSec ?? 1
        );
        reply({ ok: res.ok, error: res.error });
        if (res.ok && res.message) {
          this.broadcastVoiceClipFromHost({
            messageId: res.message.id,
            senderId: res.message.senderId,
            senderName: res.message.senderName,
            senderAvatar: res.message.senderAvatar,
            audioDataUrl: payload.audioDataUrl,
            durationSec: res.message.audioDurationSec ?? 1,
            timestamp: res.message.timestamp,
          });
          this.broadcastHostState();
        }
        return;
      }

      case 'room:leave': {
        const pid = this.clientToPlayer.get(msg.clientId);
        if (pid) {
          this.clientToPlayer.delete(msg.clientId);
          this.clientLastSeen.delete(msg.clientId);
          if (this.playerToClient.get(pid) === msg.clientId) {
            this.playerToClient.delete(pid);
            const p = engine.players.get(pid);
            if (p) {
              p.connected = false;
              this.broadcastHostState();
            }
          }
        }
        reply({ ok: true });
        return;
      }

      default:
        reply({ ok: false, error: '不支持的操作' });
    }
  }

  private handleGuestWireMessage(rawPayload: string): void {
    let msg: WireMessage;
    try {
      msg = JSON.parse(rawPayload) as WireMessage;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'host_closed') {
      this.hostExplicitlyClosed = true;
      this.hostMarkedOffline = true;
      this.probeInFlight = false;
      if (this.probeTimeoutTimer !== null) {
        clearTimeout(this.probeTimeoutTimer);
        this.probeTimeoutTimer = null;
      }
      this.emitHostStatus({
        offline: true,
        closed: true,
        reason: msg.reason || '房主已离开并关闭了房间',
      });
      return;
    }

    // Any valid message from host refreshes liveness & cancels pending offline probe
    this.lastHostSeenAt = Date.now();
    this.probeInFlight = false;
    if (this.probeTimeoutTimer !== null) {
      clearTimeout(this.probeTimeoutTimer);
      this.probeTimeoutTimer = null;
    }
    if (this.hostMarkedOffline) {
      this.hostMarkedOffline = false;
      this.hostExplicitlyClosed = false;
      this.emitHostStatus({ offline: false, closed: false });
    }

    if (msg.type === 'state') {
      this.emitLocalState(msg.state);
    } else if (msg.type === 'voice') {
      this.emitVoiceClip(msg.clip);
    } else if (msg.type === 'ack') {
      const cb = this.pendingAcks.get(msg.reqId);
      if (cb) {
        this.pendingAcks.delete(msg.reqId);
        cb(msg.res);
      }
    }
  }

  /**
   * Connects to the fastest available broker via parallel "Happy Eyeballs" racing.
   * Immediately closes losing sockets once the first broker returns CONNACK.
   */
  private raceBrokersOnce(
    clientId: string
  ): Promise<{ mqtt: MqttWsClient; broker: RelayBrokerConfig }> {
    const candidates: RelayBrokerConfig[] = this.customBrokerUrl
      ? [{ id: 0, name: 'Custom', url: this.customBrokerUrl, raceDelayMs: 0 }]
      : [...RELAY_BROKERS];

    return new Promise((resolve, reject) => {
      let settled = false;
      let failedCount = 0;
      const spawnedClients: MqttWsClient[] = [];
      const delayTimers: Array<ReturnType<typeof setTimeout>> = [];

      const cleanupExcept = (winner?: MqttWsClient) => {
        for (const t of delayTimers) clearTimeout(t);
        delayTimers.length = 0;
        for (const c of spawnedClients) {
          if (c !== winner) {
            c.close();
          }
        }
      };

      const startCandidate = (broker: RelayBrokerConfig) => {
        if (settled) return;
        const client = new MqttWsClient({
          brokerUrl: broker.url,
          clientId,
          username: broker.username,
          password: broker.password,
          connectTimeoutMs: 7500,
        });
        spawnedClients.push(client);

        client
          .connect()
          .then(() => {
            if (settled) {
              client.close();
              return;
            }
            settled = true;
            cleanupExcept(client);
            resolve({ mqtt: client, broker });
          })
          .catch(() => {
            client.close();
            failedCount += 1;
            if (!settled && failedCount >= candidates.length) {
              settled = true;
              cleanupExcept();
              reject(new Error('连接中继服务器超时（已尝试全部备用线路），请检查网络后重试'));
            }
          });
      };

      for (const broker of candidates) {
        const delay = broker.raceDelayMs ?? 0;
        if (delay > 0) {
          delayTimers.push(setTimeout(() => startCandidate(broker), delay));
        } else {
          startCandidate(broker);
        }
      }
    });
  }

  private async connectFastestBrokerForHost(
    clientId: string
  ): Promise<{ mqtt: MqttWsClient; broker: RelayBrokerConfig }> {
    try {
      return await this.raceBrokersOnce(clientId);
    } catch {
      // Automatic second wave in case of momentary mobile network / DNS hiccup
      await new Promise((r) => setTimeout(r, 400));
      return await this.raceBrokersOnce(clientId);
    }
  }

  public async createRoom(payload: CreateRoomPayload): Promise<RoomAuthResponse> {
    const nickname = (payload.nickname ?? '').trim();
    if (!nickname) {
      return { ok: false, error: '请输入你的昵称' };
    }

    this.teardown();
    this.myClientId = `jkr_h_${randomHex(5)}`;

    let mqtt: MqttWsClient;
    let chosenBroker: RelayBrokerConfig;
    try {
      const result = await this.connectFastestBrokerForHost(this.myClientId);
      mqtt = result.mqtt;
      chosenBroker = result.broker;
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : '连接实时中继服务超时，请切换网络（如 4G/5G 或 Wi-Fi）后重试',
      };
    }

    const roomCode = generateRoomCodeForBroker(chosenBroker.id);
    mqtt.setCallbacks({
      onMessage: (_topic, data) => this.handleHostWireMessage(data),
      onReconnected: () => {
        if (this.activeRoomCode && this.mqtt?.connected) {
          this.mqtt.publish(
            broadcastTopic(this.activeRoomCode),
            JSON.stringify({ type: 'host_ping', ts: Date.now() } satisfies WireMessage)
          );
        }
        this.broadcastHostState();
      },
    });

    try {
      await mqtt.subscribe(hostTopic(roomCode));
    } catch (err) {
      mqtt.close();
      return {
        ok: false,
        error: err instanceof Error ? err.message : '订阅房间频道失败，请重试',
      };
    }

    const engine = new PokerTableEngine(roomCode, payload.config);
    const playerId = randomHex(8);
    const sessionToken = randomHex(16);
    engine.addPlayer({
      id: playerId,
      token: sessionToken,
      nickname,
      avatar: payload.avatar || '🦊',
      isHost: true,
    });

    this.role = 'host';
    this.mqtt = mqtt;
    this.engine = engine;
    this.hostPlayerId = playerId;
    this.activeRoomCode = roomCode;

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', this.beforeUnloadHandler);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.hostPingTimer = setInterval(() => {
      if (this.activeRoomCode && this.mqtt?.connected) {
        this.mqtt.publish(
          broadcastTopic(this.activeRoomCode),
          JSON.stringify({ type: 'host_ping', ts: Date.now() } satisfies WireMessage)
        );
      }
    }, HOST_HEARTBEAT_MS);

    this.presenceSweepTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [cid, lastSeen] of this.clientLastSeen.entries()) {
        if (now - lastSeen > GUEST_OFFLINE_TIMEOUT_MS) {
          const pid = this.clientToPlayer.get(cid);
          if (pid) {
            const p = this.engine?.players.get(pid);
            if (p && p.connected) {
              p.connected = false;
              changed = true;
            }
          }
        }
      }
      if (changed) this.broadcastHostState();
    }, 15000);

    this.broadcastHostState();
    return { ok: true, roomCode, playerId, sessionToken };
  }

  /**
   * Actively probes the host before ever declaring the host offline.
   * Also used by the UI's "重新检测连接" button.
   */
  public probeHostLiveness(): void {
    if (this.role !== 'guest' || !this.activeRoomCode) return;
    this.mqtt?.ensureAlive();
    if (!this.mqtt?.connected) return;
    if (this.probeInFlight) return;

    this.probeInFlight = true;
    const probeSentAt = Date.now();
    this.mqtt.publish(
      hostTopic(this.activeRoomCode),
      JSON.stringify({
        type: 'probe_host',
        clientId: this.myClientId,
        ts: probeSentAt,
      } satisfies WireMessage)
    );

    if (this.probeTimeoutTimer !== null) {
      clearTimeout(this.probeTimeoutTimer);
    }
    this.probeTimeoutTimer = setTimeout(() => {
      this.probeTimeoutTimer = null;
      this.probeInFlight = false;
      // Only mark offline if OUR OWN relay connection is healthy and host still never answered
      if (
        this.role === 'guest' &&
        this.mqtt?.connected &&
        !this.hostMarkedOffline &&
        this.lastHostSeenAt < probeSentAt
      ) {
        this.hostMarkedOffline = true;
        this.emitHostStatus({
          offline: true,
          closed: false,
          reason: '暂未收到房主响应，可能房主已切到后台或关闭网页',
        });
      }
    }, HOST_PROBE_TIMEOUT_MS);
  }

  private async ensureGuestChannel(roomCode: string): Promise<{ ok: boolean; error?: string }> {
    const upper = roomCode.trim().toUpperCase();
    if (
      this.role === 'guest' &&
      this.activeRoomCode === upper &&
      this.mqtt?.connected
    ) {
      return { ok: true };
    }

    this.teardown();
    this.myClientId = `jkr_g_${randomHex(6)}`;

    const targetBroker: RelayBrokerConfig = this.customBrokerUrl
      ? { id: 0, name: 'Custom', url: this.customBrokerUrl }
      : decodeBrokerFromRoomCode(upper);

    const mqtt = new MqttWsClient({
      brokerUrl: targetBroker.url,
      clientId: this.myClientId,
      username: targetBroker.username,
      password: targetBroker.password,
      connectTimeoutMs: 7500,
      onMessage: (_topic, data) => this.handleGuestWireMessage(data),
      onReconnected: () => {
        this.lastHostSeenAt = Date.now();
        if (this.activeRoomCode && this.guestSessionToken) {
          void this.sendGuestRequest<RoomAuthResponse>('room:reconnect', {
            roomCode: this.activeRoomCode,
            sessionToken: this.guestSessionToken,
          });
        }
      },
    });

    try {
      await mqtt.connectWithRetry(3);
      await mqtt.subscribe(clientTopic(upper, this.myClientId));
      await mqtt.subscribe(broadcastTopic(upper));
    } catch (err) {
      mqtt.close();
      return {
        ok: false,
        error:
          err instanceof Error
            ? `${err.message}，请切换网络或稍后重试`
            : '连接实时中继服务失败，请重试',
      };
    }

    this.role = 'guest';
    this.mqtt = mqtt;
    this.activeRoomCode = upper;
    this.lastHostSeenAt = Date.now();
    this.hostMarkedOffline = false;
    this.hostExplicitlyClosed = false;
    this.emitHostStatus({ offline: false, closed: false });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.heartbeatTimer = setInterval(() => {
      if (this.activeRoomCode && this.mqtt?.connected) {
        this.mqtt.publish(
          hostTopic(this.activeRoomCode),
          JSON.stringify({
            type: 'heartbeat',
            clientId: this.myClientId,
          } satisfies WireMessage)
        );
      }
    }, GUEST_HEARTBEAT_MS);

    this.hostWatchdogTimer = setInterval(() => {
      // Never false-alarm when tab is hidden or our own relay socket is reconnecting
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (
        this.role === 'guest' &&
        this.mqtt?.connected &&
        !this.hostMarkedOffline &&
        !this.probeInFlight &&
        this.lastHostSeenAt > 0 &&
        Date.now() - this.lastHostSeenAt > HOST_SILENCE_PROBE_MS
      ) {
        // Send an active probe first rather than immediately showing offline!
        this.probeHostLiveness();
      }
    }, 5000);

    return { ok: true };
  }

  private sendGuestRequest<T>(event: string, payload?: unknown, timeoutMs = 9000): Promise<T> {
    return new Promise<T>((resolve) => {
      if (!this.activeRoomCode || !this.mqtt?.connected) {
        resolve({ ok: false, error: '与房主连接已断开，请刷新重连' } as T);
        return;
      }

      const reqId = randomHex(6);
      const timer = setTimeout(() => {
        if (this.pendingAcks.has(reqId)) {
          this.pendingAcks.delete(reqId);
          resolve({
            ok: false,
            error:
              event === 'room:join' || event === 'room:reconnect'
                ? '未收到房主响应：请确认房间号正确，且房主网页处于打开状态'
                : '操作响应超时，请重试',
          } as T);
        }
      }, timeoutMs);

      this.pendingAcks.set(reqId, (res) => {
        clearTimeout(timer);
        resolve(res as T);
      });

      const ok = this.mqtt.publish(
        hostTopic(this.activeRoomCode),
        JSON.stringify({
          type: 'req',
          reqId,
          clientId: this.myClientId,
          event,
          payload,
        } satisfies WireMessage)
      );

      if (!ok) {
        clearTimeout(timer);
        this.pendingAcks.delete(reqId);
        resolve({ ok: false, error: '发送请求失败，请检查网络' } as T);
      }
    });
  }

  public async joinRoom(payload: JoinRoomPayload): Promise<RoomAuthResponse> {
    const code = (payload.roomCode ?? '').trim().toUpperCase();
    if (!code) return { ok: false, error: '请输入 6 位房间号' };

    const chan = await this.ensureGuestChannel(code);
    if (!chan.ok) return { ok: false, error: chan.error };

    const res = await this.sendGuestRequest<RoomAuthResponse>('room:join', {
      ...payload,
      roomCode: code,
    });
    if (res.ok && res.sessionToken) {
      this.guestSessionToken = res.sessionToken;
    } else {
      this.teardown();
    }
    return res;
  }

  public async reconnectRoom(payload: ReconnectPayload): Promise<RoomAuthResponse> {
    const code = (payload.roomCode ?? '').trim().toUpperCase();
    if (!code || !payload.sessionToken) {
      return { ok: false, error: '无效重连参数' };
    }
    if (this.role === 'host' && this.engine?.roomCode === code && this.hostPlayerId) {
      this.broadcastHostState();
      return {
        ok: true,
        roomCode: code,
        playerId: this.hostPlayerId,
        sessionToken: payload.sessionToken,
      };
    }

    const chan = await this.ensureGuestChannel(code);
    if (!chan.ok) return { ok: false, error: chan.error };

    const res = await this.sendGuestRequest<RoomAuthResponse>('room:reconnect', {
      roomCode: code,
      sessionToken: payload.sessionToken,
    });
    if (res.ok && res.sessionToken) {
      this.guestSessionToken = res.sessionToken;
    } else {
      this.teardown();
    }
    return res;
  }

  public async startGame(): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.startGame(this.hostPlayerId);
      if (res.ok) {
        this.syncHostAutomation();
        this.broadcastHostState();
      }
      return res;
    }
    return { ok: false, error: '只有房主可以开始游戏' };
  }

  public async nextHand(): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine) {
      if (this.engine.phase !== 'hand_result' && this.engine.phase !== 'paused_for_rebuy') {
        return { ok: false, error: '当前阶段无法开始下一手' };
      }
      this.clearNextHandTimer();
      const res = this.engine.startNextHand();
      if (res.ok) {
        this.syncHostAutomation();
        this.broadcastHostState();
      }
      return res;
    }
    return { ok: false, error: '只有房主可以开始下一手' };
  }

  public async performAction(payload: PlayerActionPayload): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.performAction(this.hostPlayerId, payload.action, payload.amount);
      if (res.ok) {
        this.syncHostAutomation();
        this.broadcastHostState();
      }
      return res;
    }
    return this.sendGuestRequest<SimpleAck>('game:action', payload);
  }

  public async sit(preferredSeat?: number): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.requestSeat(this.hostPlayerId, preferredSeat);
      if (res.ok) this.broadcastHostState();
      return res;
    }
    return this.sendGuestRequest<SimpleAck>('room:sit', preferredSeat);
  }

  public async stand(): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.standUpToSpectate(this.hostPlayerId);
      if (res.ok) this.broadcastHostState();
      return res;
    }
    return this.sendGuestRequest<SimpleAck>('room:stand');
  }

  public async rebuy(payload: RebuyPayload): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.grantHostRebuy(
        this.hostPlayerId,
        payload.targetPlayerId,
        payload.amount
      );
      if (res.ok) this.broadcastHostState();
      return res;
    }
    return { ok: false, error: '只有房主可以补充饼干' };
  }

  public async endGame(): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine) {
      this.clearAllTimers();
      this.engine.finishGame('房主提前结束了本场对局');
      this.broadcastHostState();
      return { ok: true };
    }
    return { ok: false, error: '只有房主可以结束本场对局' };
  }

  public async resetGame(newConfig?: Partial<RoomConfig>): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      this.clearAllTimers();
      const res = this.engine.resetForNewGame(this.hostPlayerId, newConfig);
      if (res.ok) this.broadcastHostState();
      return res;
    }
    return { ok: false, error: '只有房主可以重新开局' };
  }

  public async showCards(): Promise<{ ok: boolean }> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const ok = this.engine.showFoldWinnerCards(this.hostPlayerId);
      if (ok) this.broadcastHostState();
      return { ok };
    }
    return this.sendGuestRequest<{ ok: boolean }>('room:show_cards');
  }

  public async sendChat(text: string): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.addChatMessage(this.hostPlayerId, text);
      if (res.ok) this.broadcastHostState();
      return res;
    }
    return this.sendGuestRequest<SimpleAck>('room:chat', text);
  }

  public async sendVoice(payload: VoiceSendPayload): Promise<SimpleAck> {
    if (this.role === 'host' && this.engine && this.hostPlayerId) {
      const res = this.engine.addVoiceMessage(
        this.hostPlayerId,
        payload.audioDataUrl,
        payload.durationSec
      );
      if (res.ok && res.message) {
        this.broadcastVoiceClipFromHost({
          messageId: res.message.id,
          senderId: res.message.senderId,
          senderName: res.message.senderName,
          senderAvatar: res.message.senderAvatar,
          audioDataUrl: payload.audioDataUrl,
          durationSec: res.message.audioDurationSec ?? 1,
          timestamp: res.message.timestamp,
        });
        this.broadcastHostState();
      }
      return { ok: res.ok, error: res.error };
    }
    return this.sendGuestRequest<SimpleAck>('room:voice', payload, 12000);
  }

  public checkConnection(): void {
    this.mqtt?.ensureAlive();
    if (this.role === 'guest') {
      this.probeInFlight = false;
      this.probeHostLiveness();
    } else if (this.role === 'host') {
      this.broadcastHostState();
    }
  }

  public leaveRoom(): void {
    if (this.role === 'host' && this.activeRoomCode && this.mqtt?.connected) {
      this.mqtt.publish(
        broadcastTopic(this.activeRoomCode),
        JSON.stringify({
          type: 'host_closed',
          reason: '房主已退出房间，本局已结束',
        } satisfies WireMessage)
      );
    } else if (this.role === 'guest' && this.activeRoomCode && this.mqtt?.connected) {
      this.mqtt.publish(
        hostTopic(this.activeRoomCode),
        JSON.stringify({
          type: 'req',
          reqId: 'leave',
          clientId: this.myClientId,
          event: 'room:leave',
        } satisfies WireMessage)
      );
    }
    this.emitHostStatus({ offline: false, closed: false });
    this.teardown();
  }
}
