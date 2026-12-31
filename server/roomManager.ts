import { randomBytes, randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type {
  CreateRoomPayload,
  JoinRoomPayload,
  PlayerActionPayload,
  RebuyPayload,
  ReconnectPayload,
  RoomAuthResponse,
  RoomConfig,
  VoiceClipEvent,
  VoiceSendPayload,
} from '../shared/types.js';
import { PokerTableEngine } from './engine/gameEngine.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const AUTO_NEXT_HAND_MS = 15000;
const AUTO_RUNOUT_STEP_MS = 1100;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

interface ManagedRoom {
  engine: PokerTableEngine;
  socketToPlayer: Map<string, string>;
  playerToSocket: Map<string, string>;
  lastActivityAt: number;
  turnTimer: NodeJS.Timeout | null;
  turnDeadline: number | null;
  runoutTimer: NodeJS.Timeout | null;
  nextHandTimer: NodeJS.Timeout | null;
  autoNextHandAt: number | null;
}

export class RoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();
  private readonly socketRoomMap = new Map<string, string>();
  private readonly io: Server;
  private cleanupTimer: NodeJS.Timeout;

  constructor(io: Server) {
    this.io = io;
    this.cleanupTimer = setInterval(() => this.cleanupIdleRooms(), 5 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getRoomSummary(rawCode: string): {
    exists: boolean;
    roomCode?: string;
    roomName?: string;
    playerCount?: number;
    seatedCount?: number;
    maxPlayers?: number;
    phase?: string;
  } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { exists: false };
    const players = Array.from(room.engine.players.values());
    return {
      exists: true,
      roomCode: code,
      roomName: room.engine.config.roomName,
      playerCount: players.length,
      seatedCount: players.filter((p) => p.seatIndex !== null).length,
      maxPlayers: room.engine.config.maxPlayers,
      phase: room.engine.phase,
    };
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_CHARS[randomInt(0, ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return randomBytes(3).toString('hex').toUpperCase();
  }

  private generateId(): string {
    return randomBytes(8).toString('hex');
  }

  private generateToken(): string {
    return randomBytes(16).toString('hex');
  }

  private clearTimers(room: ManagedRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadline = null;
    if (room.runoutTimer) {
      clearTimeout(room.runoutTimer);
      room.runoutTimer = null;
    }
    if (room.nextHandTimer) {
      clearTimeout(room.nextHandTimer);
      room.nextHandTimer = null;
    }
    room.autoNextHandAt = null;
  }

  private clearTurnTimer(room: ManagedRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnDeadline = null;
  }

  private clearNextHandTimer(room: ManagedRoom): void {
    if (room.nextHandTimer) {
      clearTimeout(room.nextHandTimer);
      room.nextHandTimer = null;
    }
    room.autoNextHandAt = null;
  }

  public broadcastRoomState(room: ManagedRoom): void {
    room.lastActivityAt = Date.now();
    for (const [playerId, socketId] of room.playerToSocket.entries()) {
      const state = room.engine.getStateViewForPlayer(playerId, {
        turnDeadline: room.turnDeadline,
        autoNextHandAt: room.autoNextHandAt,
      });
      this.io.to(socketId).emit('room:state', state);
    }
  }

  private syncRoomAutomation(room: ManagedRoom): void {
    const engine = room.engine;

    // 1. Handle stepped auto-runout (All-In reveal)
    if (engine.phase === 'playing' && engine.autoRunoutPending) {
      this.clearTurnTimer(room);
      this.clearNextHandTimer(room);
      if (!room.runoutTimer) {
        room.runoutTimer = setTimeout(() => {
          room.runoutTimer = null;
          engine.stepAutoRunout();
          this.syncRoomAutomation(room);
          this.broadcastRoomState(room);
        }, AUTO_RUNOUT_STEP_MS);
      }
      return;
    }

    // 2. Handle turn timeout if enabled
    if (engine.phase === 'playing' && engine.turnPlayerId) {
      this.clearNextHandTimer(room);
      this.clearTurnTimer(room);
      const timeoutSec = engine.config.turnTimeoutSec;
      if (timeoutSec > 0) {
        const expectedTurnId = engine.turnPlayerId;
        const expectedHand = engine.handNumber;
        room.turnDeadline = Date.now() + timeoutSec * 1000;
        room.turnTimer = setTimeout(() => {
          room.turnTimer = null;
          room.turnDeadline = null;
          if (
            engine.phase === 'playing' &&
            engine.handNumber === expectedHand &&
            engine.turnPlayerId === expectedTurnId
          ) {
            const p = engine.players.get(expectedTurnId);
            if (p) {
              engine.addLog(`${p.nickname} 行动超时，系统自动处理`, 'system');
            }
            engine.performTimeoutAction(expectedTurnId);
            this.syncRoomAutomation(room);
            this.broadcastRoomState(room);
          }
        }, timeoutSec * 1000);
      }
      return;
    }

    // 3. Handle auto-next-hand countdown after hand_result
    if (engine.phase === 'hand_result') {
      this.clearTurnTimer(room);
      if (!room.nextHandTimer) {
        room.autoNextHandAt = Date.now() + AUTO_NEXT_HAND_MS;
        room.nextHandTimer = setTimeout(() => {
          room.nextHandTimer = null;
          room.autoNextHandAt = null;
          if (engine.phase === 'hand_result') {
            engine.startNextHand();
            this.syncRoomAutomation(room);
            this.broadcastRoomState(room);
          }
        }, AUTO_NEXT_HAND_MS);
      }
      return;
    }

    // 4. Lobby / Paused / Finished -> clear all active timers
    this.clearTimers(room);
  }

  private bindSocketToPlayer(socket: Socket, room: ManagedRoom, playerId: string): void {
    // Detach socket from any previous room
    this.detachSocket(socket);

    // If this player already had another active socket (e.g. second tab), replace binding
    const prevSocketId = room.playerToSocket.get(playerId);
    if (prevSocketId && prevSocketId !== socket.id) {
      room.socketToPlayer.delete(prevSocketId);
      this.socketRoomMap.delete(prevSocketId);
    }

    room.socketToPlayer.set(socket.id, playerId);
    room.playerToSocket.set(playerId, socket.id);
    this.socketRoomMap.set(socket.id, room.engine.roomCode);

    const player = room.engine.players.get(playerId);
    if (player) {
      player.connected = true;
    }
    socket.join(room.engine.roomCode);
  }

  private detachSocket(socket: Socket): void {
    const prevCode = this.socketRoomMap.get(socket.id);
    if (!prevCode) return;
    this.socketRoomMap.delete(socket.id);

    const room = this.rooms.get(prevCode);
    if (!room) return;

    const playerId = room.socketToPlayer.get(socket.id);
    room.socketToPlayer.delete(socket.id);
    if (playerId && room.playerToSocket.get(playerId) === socket.id) {
      room.playerToSocket.delete(playerId);
      const player = room.engine.players.get(playerId);
      if (player) {
        player.connected = false;
      }
      this.broadcastRoomState(room);
    }
    socket.leave(prevCode);
  }

  private getRoomAndPlayer(socket: Socket): { room: ManagedRoom; playerId: string } | null {
    const code = this.socketRoomMap.get(socket.id);
    if (!code) return null;
    const room = this.rooms.get(code);
    if (!room) return null;
    const playerId = room.socketToPlayer.get(socket.id);
    if (!playerId) return null;
    return { room, playerId };
  }

  public registerSocketHandlers(socket: Socket): void {
    socket.on(
      'room:create',
      (payload: CreateRoomPayload, cb?: (res: RoomAuthResponse) => void) => {
        try {
          const nickname = (payload?.nickname ?? '').trim();
          if (!nickname) {
            cb?.({ ok: false, error: '请输入你的昵称' });
            return;
          }

          const roomCode = this.generateRoomCode();
          const engine = new PokerTableEngine(roomCode, payload.config ?? {});
          const playerId = this.generateId();
          const sessionToken = this.generateToken();

          engine.addPlayer({
            id: playerId,
            token: sessionToken,
            nickname,
            avatar: payload.avatar || '🦊',
            isHost: true,
          });

          const room: ManagedRoom = {
            engine,
            socketToPlayer: new Map(),
            playerToSocket: new Map(),
            lastActivityAt: Date.now(),
            turnTimer: null,
            turnDeadline: null,
            runoutTimer: null,
            nextHandTimer: null,
            autoNextHandAt: null,
          };

          this.rooms.set(roomCode, room);
          this.bindSocketToPlayer(socket, room, playerId);
          this.broadcastRoomState(room);

          cb?.({ ok: true, roomCode, playerId, sessionToken });
        } catch (err) {
          cb?.({
            ok: false,
            error: err instanceof Error ? err.message : '创建房间失败',
          });
        }
      }
    );

    socket.on(
      'room:join',
      (payload: JoinRoomPayload, cb?: (res: RoomAuthResponse) => void) => {
        try {
          const code = (payload?.roomCode ?? '').trim().toUpperCase();
          const room = this.rooms.get(code);
          if (!room) {
            cb?.({ ok: false, error: '房间不存在或已过期，请核对房间号' });
            return;
          }

          // Try token reconnect first
          if (payload.sessionToken) {
            const existing = Array.from(room.engine.players.values()).find(
              (p) => p.token === payload.sessionToken
            );
            if (existing) {
              this.bindSocketToPlayer(socket, room, existing.id);
              this.broadcastRoomState(room);
              cb?.({
                ok: true,
                roomCode: code,
                playerId: existing.id,
                sessionToken: existing.token,
              });
              return;
            }
          }

          const nickname = (payload?.nickname ?? '').trim();
          if (!nickname) {
            cb?.({ ok: false, error: '请输入你的昵称' });
            return;
          }

          const playerId = this.generateId();
          const sessionToken = this.generateToken();
          room.engine.addPlayer({
            id: playerId,
            token: sessionToken,
            nickname,
            avatar: payload.avatar || '🐼',
            isHost: false,
          });

          this.bindSocketToPlayer(socket, room, playerId);
          this.broadcastRoomState(room);
          cb?.({ ok: true, roomCode: code, playerId, sessionToken });
        } catch (err) {
          cb?.({
            ok: false,
            error: err instanceof Error ? err.message : '加入房间失败',
          });
        }
      }
    );

    socket.on(
      'room:reconnect',
      (payload: ReconnectPayload, cb?: (res: RoomAuthResponse) => void) => {
        const code = (payload?.roomCode ?? '').trim().toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          cb?.({ ok: false, error: '房间不存在或已关闭' });
          return;
        }
        const existing = Array.from(room.engine.players.values()).find(
          (p) => p.token === payload.sessionToken
        );
        if (!existing) {
          cb?.({ ok: false, error: '未找到历史会话，请重新输入昵称加入' });
          return;
        }
        this.bindSocketToPlayer(socket, room, existing.id);
        this.broadcastRoomState(room);
        cb?.({
          ok: true,
          roomCode: code,
          playerId: existing.id,
          sessionToken: existing.token,
        });
      }
    );

    socket.on('room:sit', (preferredSeat: number | undefined, cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const res = ctx.room.engine.requestSeat(ctx.playerId, preferredSeat);
      if (res.ok) this.broadcastRoomState(ctx.room);
      cb?.(res);
    });

    socket.on('room:stand', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const res = ctx.room.engine.standUpToSpectate(ctx.playerId);
      if (res.ok) this.broadcastRoomState(ctx.room);
      cb?.(res);
    });

    socket.on('room:start', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const res = ctx.room.engine.startGame(ctx.playerId);
      if (res.ok) {
        this.syncRoomAutomation(ctx.room);
        this.broadcastRoomState(ctx.room);
      }
      cb?.(res);
    });

    socket.on('room:next_hand', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const p = ctx.room.engine.players.get(ctx.playerId);
      if (!p?.isHost) return cb?.({ ok: false, error: '只有房主可以立即开始下一手' });
      if (ctx.room.engine.phase !== 'hand_result' && ctx.room.engine.phase !== 'paused_for_rebuy') {
        return cb?.({ ok: false, error: '当前阶段无法开始下一手' });
      }
      this.clearNextHandTimer(ctx.room);
      const res = ctx.room.engine.startNextHand();
      if (res.ok) {
        this.syncRoomAutomation(ctx.room);
        this.broadcastRoomState(ctx.room);
      }
      cb?.(res);
    });

    socket.on('room:rebuy', (payload: RebuyPayload, cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const res = ctx.room.engine.grantHostRebuy(
        ctx.playerId,
        payload.targetPlayerId,
        payload.amount
      );
      if (res.ok) {
        this.broadcastRoomState(ctx.room);
      }
      cb?.(res);
    });

    socket.on('room:end_game', (cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const p = ctx.room.engine.players.get(ctx.playerId);
      if (!p?.isHost) return cb?.({ ok: false, error: '只有房主可以结束本场对局' });
      this.clearTimers(ctx.room);
      ctx.room.engine.finishGame('房主提前结束了本场对局');
      this.broadcastRoomState(ctx.room);
      cb?.({ ok: true });
    });

    socket.on(
      'room:reset_game',
      (newConfig: Partial<RoomConfig> | undefined, cb?: (res: { ok: boolean; error?: string }) => void) => {
        const ctx = this.getRoomAndPlayer(socket);
        if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
        this.clearTimers(ctx.room);
        const res = ctx.room.engine.resetForNewGame(ctx.playerId, newConfig);
        if (res.ok) {
          this.broadcastRoomState(ctx.room);
        }
        cb?.(res);
      }
    );

    socket.on('room:show_cards', (cb?: (res: { ok: boolean }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false });
      const ok = ctx.room.engine.showFoldWinnerCards(ctx.playerId);
      if (ok) this.broadcastRoomState(ctx.room);
      cb?.({ ok });
    });

    socket.on('room:chat', (text: string, cb?: (res: { ok: boolean; error?: string }) => void) => {
      const ctx = this.getRoomAndPlayer(socket);
      if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
      const res = ctx.room.engine.addChatMessage(ctx.playerId, text);
      if (res.ok) this.broadcastRoomState(ctx.room);
      cb?.(res);
    });

    socket.on(
      'room:voice',
      (payload: VoiceSendPayload, cb?: (res: { ok: boolean; error?: string }) => void) => {
        const ctx = this.getRoomAndPlayer(socket);
        if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
        const res = ctx.room.engine.addVoiceMessage(
          ctx.playerId,
          payload?.audioDataUrl ?? '',
          payload?.durationSec ?? 1
        );
        if (res.ok && res.message) {
          const clip: VoiceClipEvent = {
            messageId: res.message.id,
            senderId: res.message.senderId,
            senderName: res.message.senderName,
            senderAvatar: res.message.senderAvatar,
            audioDataUrl: payload.audioDataUrl,
            durationSec: res.message.audioDurationSec ?? 1,
            timestamp: res.message.timestamp,
          };
          this.io.to(ctx.room.engine.roomCode).emit('room:voice', clip);
          this.broadcastRoomState(ctx.room);
        }
        cb?.({ ok: res.ok, error: res.error });
      }
    );

    socket.on(
      'game:action',
      (payload: PlayerActionPayload, cb?: (res: { ok: boolean; error?: string }) => void) => {
        const ctx = this.getRoomAndPlayer(socket);
        if (!ctx) return cb?.({ ok: false, error: '未加入房间' });
        const res = ctx.room.engine.performAction(ctx.playerId, payload.action, payload.amount);
        if (res.ok) {
          this.syncRoomAutomation(ctx.room);
          this.broadcastRoomState(ctx.room);
        }
        cb?.(res);
      }
    );

    socket.on('room:leave', () => {
      this.detachSocket(socket);
    });

    socket.on('disconnect', () => {
      this.detachSocket(socket);
    });
  }

  private cleanupIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = Array.from(room.engine.players.values()).some((p) => p.connected);
      if (!anyConnected && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        this.clearTimers(room);
        this.rooms.delete(code);
      }
    }
  }

  public dispose(): void {
    clearInterval(this.cleanupTimer);
    for (const room of this.rooms.values()) {
      this.clearTimers(room);
    }
    this.rooms.clear();
  }
}
