import {
  type ActionLogEntry,
  type ActionOptions,
  type Card,
  type ChatMessage,
  type EvaluatedHand,
  type HandResultSummary,
  type PlayerActionType,
  type PlayerLastAction,
  type PlayerStatus,
  type PlayerView,
  type PotSlice,
  type RoomConfig,
  type RoomPhase,
  type RoomStateView,
  type SettlementEntry,
  type Street,
} from '../../shared/types.js';
import { filterSensitiveText } from '../../shared/contentFilter.js';
import { formatCard, shuffleDeck } from './deck.js';
import { evaluateBestHand } from './evaluator.js';
import { calculatePots, distributePots } from './pots.js';

export interface InternalPlayer {
  id: string;
  token: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  connected: boolean;
  seatIndex: number | null;
  lastSeatIndex: number | null;
  chips: number;
  totalBuyIn: number;
  rebuyCount: number;
  handsWon: number;
  pendingRebuyAmount: number;
  pendingJoinSeat: number | null;
  status: PlayerStatus;
  currentBet: number;
  totalHandBet: number;
  holeCards: Card[];
  hasActedThisStreet: boolean;
  lastActedRaiseVersion: number;
  lastAction?: PlayerLastAction;
  evaluatedHand?: EvaluatedHand;
  wonAmount?: number;
}

export interface BlindScheduleInfo {
  smallBlind: number;
  bigBlind: number;
  handsUntilBlindUp: number | null;
  nextSmallBlind: number | null;
  nextBigBlind: number | null;
}

export function validateRoomConfig(raw: Partial<RoomConfig>): RoomConfig {
  const maxPlayers = Math.min(9, Math.max(2, Math.floor(Number(raw.maxPlayers ?? 9))));
  const smallBlind = Math.max(1, Math.floor(Number(raw.smallBlind ?? 5)));
  const bigBlind = Math.max(smallBlind, Math.floor(Number(raw.bigBlind ?? smallBlind * 2)));
  const initialChips = Math.max(bigBlind * 2, Math.floor(Number(raw.initialChips ?? 520)));
  const blindMode = raw.blindMode === 'escalating' ? 'escalating' : 'fixed';
  const blindIntervalHands = Math.max(1, Math.min(200, Math.floor(Number(raw.blindIntervalHands ?? 10))));
  const totalHands =
    raw.totalHands === null || raw.totalHands === undefined || Number(raw.totalHands) <= 0
      ? null
      : Math.max(1, Math.min(500, Math.floor(Number(raw.totalHands))));
  const allowHostRebuy = raw.allowHostRebuy !== false;
  const turnTimeoutSec = [0, 15, 30, 45, 60, 90].includes(Number(raw.turnTimeoutSec))
    ? Number(raw.turnTimeoutSec)
    : Math.max(0, Math.min(180, Math.floor(Number(raw.turnTimeoutSec ?? 0))));
  const roomName =
    filterSensitiveText((raw.roomName ?? '一起吃饼干').trim().slice(0, 24)) || '一起吃饼干';

  return {
    roomName,
    maxPlayers,
    initialChips,
    smallBlind,
    bigBlind,
    blindMode,
    blindIntervalHands,
    totalHands,
    allowHostRebuy,
    turnTimeoutSec,
  };
}

export class PokerTableEngine {
  public readonly roomCode: string;
  public config: RoomConfig;
  public phase: RoomPhase = 'lobby';
  public street: Street = 'preflop';
  public handNumber = 0;

  public dealerSeatIndex = -1;
  public smallBlindSeatIndex = -1;
  public bigBlindSeatIndex = -1;

  public deck: Card[] = [];
  public communityCards: Card[] = [];
  public currentBetToMatch = 0;
  public minRaiseIncrement = 0;
  public raiseVersion = 1;
  public turnPlayerId: string | null = null;
  public autoRunoutPending = false;

  public players = new Map<string, InternalPlayer>();
  public lastHandResult: HandResultSummary | null = null;
  public settlement: SettlementEntry[] | null = null;
  public logs: ActionLogEntry[] = [];
  public chatMessages: ChatMessage[] = [];
  public revealedPlayerIds = new Set<string>();
  public foldWinnerId: string | null = null;

  private logSeq = 0;
  private chatSeq = 0;
  private readonly shuffleFn: () => Card[];

  constructor(
    roomCode: string,
    config: Partial<RoomConfig>,
    options?: { shuffleFn?: () => Card[] }
  ) {
    this.roomCode = roomCode;
    this.config = validateRoomConfig(config);
    this.shuffleFn = options?.shuffleFn ?? (() => shuffleDeck());
  }

  public addLog(text: string, type: ActionLogEntry['type'] = 'system'): void {
    this.logSeq += 1;
    this.logs.push({
      id: `${this.handNumber}-${this.logSeq}`,
      timestamp: Date.now(),
      handNumber: this.handNumber,
      text,
      type,
    });
    if (this.logs.length > 120) {
      this.logs = this.logs.slice(-120);
    }
  }

  public addChatMessage(playerId: string, rawText: string): { ok: boolean; error?: string } {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    const text = filterSensitiveText((rawText ?? '').trim().slice(0, 120));
    if (!text) return { ok: false, error: '消息不能为空' };
    this.chatSeq += 1;
    this.chatMessages.push({
      id: `chat-${Date.now()}-${this.chatSeq}`,
      senderId: player.id,
      senderName: player.nickname,
      senderAvatar: player.avatar,
      text,
      timestamp: Date.now(),
    });
    if (this.chatMessages.length > 80) {
      this.chatMessages = this.chatMessages.slice(-80);
    }
    return { ok: true };
  }

  public addVoiceMessage(
    playerId: string,
    audioDataUrl: string,
    durationSec: number
  ): { ok: boolean; error?: string; message?: ChatMessage } {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    if (
      typeof audioDataUrl !== 'string' ||
      !audioDataUrl.startsWith('data:audio/') ||
      audioDataUrl.length > 180_000
    ) {
      return { ok: false, error: '语音内容过长或格式不支持' };
    }
    const cleanDuration = Math.min(10, Math.max(1, Math.round(Number(durationSec) || 1)));
    this.chatSeq += 1;
    const message: ChatMessage = {
      id: `voice-${Date.now()}-${this.chatSeq}`,
      senderId: player.id,
      senderName: player.nickname,
      senderAvatar: player.avatar,
      text: `语音 ${cleanDuration}"`,
      audioDurationSec: cleanDuration,
      timestamp: Date.now(),
    };
    this.chatMessages.push(message);
    if (this.chatMessages.length > 80) {
      this.chatMessages = this.chatMessages.slice(-80);
    }
    return { ok: true, message };
  }

  public getBlindInfo(handNum: number = Math.max(1, this.handNumber)): BlindScheduleInfo {
    const baseSB = this.config.smallBlind;
    const baseBB = this.config.bigBlind;
    if (this.config.blindMode === 'fixed') {
      return {
        smallBlind: baseSB,
        bigBlind: baseBB,
        handsUntilBlindUp: null,
        nextSmallBlind: null,
        nextBigBlind: null,
      };
    }

    const interval = Math.max(1, this.config.blindIntervalHands);
    const level = Math.min(15, Math.floor((Math.max(1, handNum) - 1) / interval));
    const multiplier = Math.pow(2, level);
    const smallBlind = baseSB * multiplier;
    const bigBlind = baseBB * multiplier;
    const handsUntilBlindUp = interval - ((Math.max(1, handNum) - 1) % interval);

    return {
      smallBlind,
      bigBlind,
      handsUntilBlindUp,
      nextSmallBlind: smallBlind * 2,
      nextBigBlind: bigBlind * 2,
    };
  }

  public findFirstFreeSeat(preferred?: number | null): number | null {
    const occupied = new Set<number>();
    for (const p of this.players.values()) {
      if (p.seatIndex !== null) occupied.add(p.seatIndex);
      if (p.pendingJoinSeat !== null) occupied.add(p.pendingJoinSeat);
    }
    if (
      preferred !== undefined &&
      preferred !== null &&
      preferred >= 0 &&
      preferred < this.config.maxPlayers &&
      !occupied.has(preferred)
    ) {
      return preferred;
    }
    for (let i = 0; i < this.config.maxPlayers; i++) {
      if (!occupied.has(i)) return i;
    }
    return null;
  }

  public addPlayer(params: {
    id: string;
    token: string;
    nickname: string;
    avatar: string;
    isHost: boolean;
  }): InternalPlayer {
    const isLobby = this.phase === 'lobby';
    const seat = isLobby ? this.findFirstFreeSeat() : null;
    const seatedNow = isLobby && seat !== null;

    const player: InternalPlayer = {
      id: params.id,
      token: params.token,
      nickname: filterSensitiveText(params.nickname.trim().slice(0, 16)) || '玩家',
      avatar: params.avatar || '🦊',
      isHost: params.isHost,
      connected: true,
      seatIndex: seatedNow ? seat : null,
      lastSeatIndex: seatedNow ? seat : null,
      chips: seatedNow ? this.config.initialChips : 0,
      totalBuyIn: seatedNow ? this.config.initialChips : 0,
      rebuyCount: 0,
      handsWon: 0,
      pendingRebuyAmount: 0,
      pendingJoinSeat: null,
      status: seatedNow ? 'waiting' : 'spectating',
      currentBet: 0,
      totalHandBet: 0,
      holeCards: [],
      hasActedThisStreet: false,
      lastActedRaiseVersion: 0,
    };

    this.players.set(player.id, player);
    this.addLog(
      seatedNow
        ? `${player.nickname} 加入了烘焙桌（${seat! + 1} 号位）`
        : `${player.nickname} 进入了房间（旁观中）`,
      'system'
    );
    return player;
  }

  /**
   * Allows a spectator or lobby player to sit in a specific (or any free) seat.
   * During an active hand, reserves the seat for the next hand.
   */
  public requestSeat(playerId: string, preferredSeat?: number): { ok: boolean; error?: string } {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    if (player.seatIndex !== null && player.status !== 'busted') {
      return { ok: false, error: '你已经在座位上了' };
    }
    if (player.status === 'busted') {
      return { ok: false, error: '饼干已吃光，请联系房主补充饼干后再入座' };
    }
    if (this.phase === 'finished') {
      return { ok: false, error: '本场对局已结束' };
    }

    const seat = this.findFirstFreeSeat(preferredSeat);
    if (seat === null) {
      return { ok: false, error: '烘焙桌已满，暂时只能旁观' };
    }

    if (this.phase === 'lobby') {
      player.seatIndex = seat;
      player.lastSeatIndex = seat;
      player.chips = this.config.initialChips;
      player.totalBuyIn = this.config.initialChips;
      player.status = 'waiting';
      player.pendingJoinSeat = null;
      this.addLog(`${player.nickname} 坐上了 ${seat + 1} 号位`, 'system');
      return { ok: true };
    }

    // Mid-game: reserve seat for next hand
    player.pendingJoinSeat = seat;
    this.addLog(`${player.nickname} 预约了 ${seat + 1} 号位，将在下一轮入座`, 'system');
    return { ok: true };
  }

  /**
   * Allows a player in lobby to stand up to spectator mode.
   */
  public standUpToSpectate(playerId: string): { ok: boolean; error?: string } {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, error: '玩家不存在' };
    if (this.phase !== 'lobby') {
      return { ok: false, error: '游戏进行中无法主动离座观战' };
    }
    player.seatIndex = null;
    player.chips = 0;
    player.totalBuyIn = 0;
    player.status = 'spectating';
    player.pendingJoinSeat = null;
    this.addLog(`${player.nickname} 切换为观战`, 'system');
    return { ok: true };
  }

  /**
   * Host grants rebuy chips to a busted player (or a spectator who already busted).
   */
  public grantHostRebuy(
    hostId: string,
    targetPlayerId: string,
    amount: number
  ): { ok: boolean; error?: string } {
    const host = this.players.get(hostId);
    if (!host || !host.isHost) {
      return { ok: false, error: '只有房主可以补充饼干' };
    }
    if (!this.config.allowHostRebuy) {
      return { ok: false, error: '当前房间未开启房主补充饼干功能' };
    }
    if (this.phase === 'finished') {
      return { ok: false, error: '本场已结束，请重新开局' };
    }

    const target = this.players.get(targetPlayerId);
    if (!target) {
      return { ok: false, error: '目标玩家不存在' };
    }
    if (target.chips > 0 && target.status !== 'busted') {
      return { ok: false, error: '只能给饼干吃光观战的玩家补充饼干' };
    }

    const cleanAmount = Math.floor(Number(amount));
    if (!Number.isFinite(cleanAmount) || cleanAmount < this.config.bigBlind) {
      return { ok: false, error: `补充饼干数不能低于大垫（${this.config.bigBlind}）` };
    }

    if (this.phase === 'playing') {
      target.pendingRebuyAmount += cleanAmount;
      this.addLog(
        `房主为 ${target.nickname} 补充 ${cleanAmount} 块饼干（下一轮自动上桌）`,
        'rebuy'
      );
      return { ok: true };
    }

    // Apply immediately between hands (hand_result or paused_for_rebuy or lobby)
    const seat = this.findFirstFreeSeat(target.lastSeatIndex);
    if (seat === null) {
      return { ok: false, error: '烘焙桌已满，暂无空位可供回归' };
    }
    target.chips += cleanAmount;
    target.totalBuyIn += cleanAmount;
    target.rebuyCount += 1;
    target.pendingRebuyAmount = 0;
    target.seatIndex = seat;
    target.lastSeatIndex = seat;
    target.status = 'waiting';
    this.addLog(`房主为 ${target.nickname} 补充 ${cleanAmount} 块饼干，重返 ${seat + 1} 号位`, 'rebuy');
    return { ok: true };
  }

  public getSeatedPlayersWithChips(): InternalPlayer[] {
    return Array.from(this.players.values())
      .filter((p) => p.seatIndex !== null && p.chips > 0 && p.status !== 'spectating')
      .sort((a, b) => a.seatIndex! - b.seatIndex!);
  }

  private applyPendingEntries(): void {
    // 1. Apply pending rebuys
    for (const p of this.players.values()) {
      if (p.pendingRebuyAmount > 0) {
        const seat = p.seatIndex ?? this.findFirstFreeSeat(p.lastSeatIndex);
        if (seat !== null) {
          p.chips += p.pendingRebuyAmount;
          p.totalBuyIn += p.pendingRebuyAmount;
          p.rebuyCount += 1;
          p.seatIndex = seat;
          p.lastSeatIndex = seat;
          p.status = 'waiting';
          this.addLog(`${p.nickname} 补充的 ${p.pendingRebuyAmount} 块饼干生效，回到 ${seat + 1} 号位`, 'rebuy');
          p.pendingRebuyAmount = 0;
        }
      }
    }

    // 2. Apply pending late-join spectators
    for (const p of this.players.values()) {
      if (p.pendingJoinSeat !== null && p.seatIndex === null) {
        const seat = this.findFirstFreeSeat(p.pendingJoinSeat);
        if (seat !== null) {
          p.seatIndex = seat;
          p.lastSeatIndex = seat;
          p.chips = this.config.initialChips;
          p.totalBuyIn += this.config.initialChips;
          p.status = 'waiting';
          this.addLog(`${p.nickname} 加入 ${seat + 1} 号位（领取 ${this.config.initialChips} 块饼干）`, 'system');
        }
        p.pendingJoinSeat = null;
      }
    }
  }

  public startGame(hostId: string): { ok: boolean; error?: string } {
    const host = this.players.get(hostId);
    if (!host || !host.isHost) {
      return { ok: false, error: '只有房主可以开始游戏' };
    }
    if (this.phase !== 'lobby') {
      return { ok: false, error: '游戏已经开始' };
    }
    const ready = this.getSeatedPlayersWithChips();
    if (ready.length < 2) {
      return { ok: false, error: '至少需要 2 名玩家入座才能开局' };
    }

    this.handNumber = 0;
    this.dealerSeatIndex = -1;
    this.settlement = null;
    this.addLog(`游戏开始！共 ${ready.length} 名玩家入桌`, 'system');
    return this.startNextHand();
  }

  public startNextHand(): { ok: boolean; error?: string } {
    if (this.phase === 'finished') {
      return { ok: false, error: '本场已结束' };
    }

    this.applyPendingEntries();

    // Check total hands limit BEFORE dealing new hand
    if (this.config.totalHands !== null && this.handNumber >= this.config.totalHands) {
      this.finishGame(`已完成设定的 ${this.config.totalHands} 轮对局`);
      return { ok: true };
    }

    const seated = this.getSeatedPlayersWithChips();
    if (seated.length < 2) {
      const hasBusted = Array.from(this.players.values()).some((p) => p.status === 'busted');
      if (this.config.allowHostRebuy && hasBusted && this.handNumber > 0) {
        this.phase = 'paused_for_rebuy';
        this.turnPlayerId = null;
        this.addLog('场上仅剩 1 名有饼干玩家，等待房主决定是否补充饼干继续或结束本场', 'system');
        return { ok: true };
      }
      this.finishGame('场上仅剩 1 名有饼干玩家，比赛结束');
      return { ok: true };
    }

    const prevBlinds = this.handNumber > 0 ? this.getBlindInfo(this.handNumber) : null;
    this.handNumber += 1;
    const blinds = this.getBlindInfo(this.handNumber);

    this.phase = 'playing';
    this.street = 'preflop';
    this.communityCards = [];
    this.deck = this.shuffleFn();
    this.lastHandResult = null;
    this.revealedPlayerIds.clear();
    this.foldWinnerId = null;
    this.autoRunoutPending = false;
    this.raiseVersion = 1;

    // Reset per-hand state
    for (const p of this.players.values()) {
      p.currentBet = 0;
      p.totalHandBet = 0;
      p.holeCards = [];
      p.hasActedThisStreet = false;
      p.lastActedRaiseVersion = 0;
      p.lastAction = undefined;
      p.evaluatedHand = undefined;
      p.wonAmount = undefined;
      if (p.seatIndex !== null && p.chips > 0) {
        p.status = 'active';
      }
    }

    if (prevBlinds && blinds.bigBlind > prevBlinds.bigBlind) {
      this.addLog(
        `底盘升级！当前小垫/大垫：${blinds.smallBlind} / ${blinds.bigBlind}`,
        'system'
      );
    }

    // Rotate dealer button clockwise among seated players
    if (this.dealerSeatIndex === -1) {
      this.dealerSeatIndex = seated[0].seatIndex!;
    } else {
      const nextDealer =
        seated.find((p) => p.seatIndex! > this.dealerSeatIndex) ?? seated[0];
      this.dealerSeatIndex = nextDealer.seatIndex!;
    }

    const dealerIdx = seated.findIndex((p) => p.seatIndex === this.dealerSeatIndex);
    let sbPlayer: InternalPlayer;
    let bbPlayer: InternalPlayer;
    let firstToActIdx: number;

    if (seated.length === 2) {
      // Heads-up rule: Dealer is Small Blind and acts first preflop
      sbPlayer = seated[dealerIdx];
      bbPlayer = seated[(dealerIdx + 1) % 2];
      firstToActIdx = dealerIdx;
    } else {
      sbPlayer = seated[(dealerIdx + 1) % seated.length];
      bbPlayer = seated[(dealerIdx + 2) % seated.length];
      firstToActIdx = (dealerIdx + 3) % seated.length;
    }

    this.smallBlindSeatIndex = sbPlayer.seatIndex!;
    this.bigBlindSeatIndex = bbPlayer.seatIndex!;

    // Post blinds
    const sbPosted = this.postBlind(sbPlayer, blinds.smallBlind, 'post_sb');
    const bbPosted = this.postBlind(bbPlayer, blinds.bigBlind, 'post_bb');

    // Deal 2 hole cards to each seated player
    for (let r = 0; r < 2; r++) {
      for (const p of seated) {
        const card = this.deck.pop();
        if (card) p.holeCards.push(card);
      }
    }

    // Determine initial bet to match
    const canActPlayers = seated.filter((p) => p.status === 'active');
    if (seated.length === 2 && canActPlayers.length <= 1) {
      // Heads-up where at least one player is already all-in from blinds
      this.currentBetToMatch = Math.max(sbPosted, bbPosted);
    } else {
      this.currentBetToMatch = Math.max(blinds.bigBlind, sbPosted, bbPosted);
    }
    this.minRaiseIncrement = blinds.bigBlind;

    this.addLog(
      `第 ${this.handNumber} 轮开始（底盘 ${blinds.smallBlind}/${blinds.bigBlind}），${sbPlayer.nickname} 小垫 ${sbPosted}，${bbPlayer.nickname} 大垫 ${bbPosted}`,
      'deal'
    );

    // Check if betting is already closed (e.g. everyone all-in on blinds)
    if (this.shouldAutoRunout()) {
      this.turnPlayerId = null;
      this.autoRunoutPending = true;
      return { ok: true };
    }

    // Pick first active player clockwise starting at firstToActIdx
    const firstActor = this.findNextActivePlayerFromIndex(seated, firstToActIdx);
    this.turnPlayerId = firstActor ? firstActor.id : null;
    if (!this.turnPlayerId) {
      this.autoRunoutPending = true;
    }
    return { ok: true };
  }

  private postBlind(
    player: InternalPlayer,
    blindAmount: number,
    type: 'post_sb' | 'post_bb'
  ): number {
    const actual = Math.min(player.chips, blindAmount);
    player.chips -= actual;
    player.currentBet += actual;
    player.totalHandBet += actual;
    player.lastAction = { type, amount: actual };
    if (player.chips === 0) {
      player.status = 'all_in';
    }
    return actual;
  }

  private findNextActivePlayerFromIndex(
    seated: InternalPlayer[],
    startIdx: number
  ): InternalPlayer | null {
    for (let offset = 0; offset < seated.length; offset++) {
      const p = seated[(startIdx + offset) % seated.length];
      if (p.status === 'active') return p;
    }
    return null;
  }

  private findNextActivePlayerAfterSeat(seatIndex: number): InternalPlayer | null {
    const active = Array.from(this.players.values())
      .filter((p) => p.seatIndex !== null && p.status === 'active')
      .sort((a, b) => a.seatIndex! - b.seatIndex!);
    if (active.length === 0) return null;
    return active.find((p) => p.seatIndex! > seatIndex) ?? active[0];
  }

  private getInHandPlayers(): InternalPlayer[] {
    return Array.from(this.players.values())
      .filter(
        (p) =>
          p.seatIndex !== null &&
          (p.status === 'active' || p.status === 'all_in' || p.status === 'folded')
      )
      .sort((a, b) => a.seatIndex! - b.seatIndex!);
  }

  private getNotFoldedPlayers(): InternalPlayer[] {
    return Array.from(this.players.values())
      .filter((p) => p.seatIndex !== null && (p.status === 'active' || p.status === 'all_in'))
      .sort((a, b) => a.seatIndex! - b.seatIndex!);
  }

  public computeActionOptions(playerId: string): ActionOptions | null {
    if (this.phase !== 'playing' || this.turnPlayerId !== playerId || this.autoRunoutPending) {
      return null;
    }
    const player = this.players.get(playerId);
    if (!player || player.status !== 'active') return null;

    const toCall = Math.max(0, this.currentBetToMatch - player.currentBet);
    const maxTotalBet = player.currentBet + player.chips;
    const canCheck = toCall === 0;
    const canCall = toCall > 0 && player.chips > toCall;
    const canAllIn = player.chips > 0;

    // Short all-in reopening check: if player already acted on current full raise version, they cannot raise again
    const alreadyActedOnRaise =
      player.hasActedThisStreet && player.lastActedRaiseVersion >= this.raiseVersion;

    const blinds = this.getBlindInfo(this.handNumber);
    let canBet = false;
    let canRaise = false;
    let minRaiseTo = maxTotalBet;

    if (this.currentBetToMatch === 0) {
      const minBet = Math.max(blinds.bigBlind, 1);
      if (player.chips > minBet) {
        canBet = true;
        minRaiseTo = minBet;
      } else if (player.chips === minBet) {
        canBet = true;
        minRaiseTo = minBet;
      }
    } else if (!alreadyActedOnRaise) {
      const requiredRaiseTo = this.currentBetToMatch + this.minRaiseIncrement;
      if (maxTotalBet >= requiredRaiseTo) {
        canRaise = true;
        minRaiseTo = requiredRaiseTo;
      }
    }

    return {
      canFold: true,
      canCheck,
      canCall,
      callAmount: Math.min(toCall, player.chips),
      canBet,
      canRaise,
      minRaiseTo,
      maxRaiseTo: maxTotalBet,
      canAllIn,
      allInAmount: player.chips,
    };
  }

  public performAction(
    playerId: string,
    action: PlayerActionType,
    targetBetAmount?: number
  ): { ok: boolean; error?: string } {
    if (this.phase !== 'playing') {
      return { ok: false, error: '当前不在对局行动阶段' };
    }
    if (this.autoRunoutPending) {
      return { ok: false, error: '正在自动出炉公共风味卡，请稍候' };
    }
    if (this.turnPlayerId !== playerId) {
      return { ok: false, error: '还没轮到你行动' };
    }

    const player = this.players.get(playerId);
    const options = this.computeActionOptions(playerId);
    if (!player || !options) {
      return { ok: false, error: '当前无法执行该操作' };
    }

    const toCall = Math.max(0, this.currentBetToMatch - player.currentBet);

    switch (action) {
      case 'fold': {
        player.status = 'folded';
        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        player.lastAction = { type: 'fold' };
        this.addLog(`${player.nickname} 不要了`, 'action');
        break;
      }
      case 'check': {
        if (!options.canCheck) {
          return { ok: false, error: `当前需要跟同份 ${toCall}，不能先等等` };
        }
        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        player.lastAction = { type: 'check' };
        this.addLog(`${player.nickname} 先等等`, 'action');
        break;
      }
      case 'call': {
        if (toCall <= 0) {
          return { ok: false, error: '当前无需补齐，请选择先等等' };
        }
        const paid = Math.min(toCall, player.chips);
        player.chips -= paid;
        player.currentBet += paid;
        player.totalHandBet += paid;
        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        if (player.chips === 0) {
          player.status = 'all_in';
          player.lastAction = { type: 'all_in', amount: player.currentBet };
          this.addLog(`${player.nickname} 全端上（${player.currentBet}）`, 'action');
        } else {
          player.lastAction = { type: 'call', amount: paid };
          this.addLog(`${player.nickname} 跟同份 ${paid}`, 'action');
        }
        break;
      }
      case 'bet': {
        if (!options.canBet) {
          return { ok: false, error: '当前请选择再加料或全端上' };
        }
        const desired = Math.floor(Number(targetBetAmount));
        if (!Number.isFinite(desired) || desired < options.minRaiseTo || desired > options.maxRaiseTo) {
          return {
            ok: false,
            error: `放入饼干数需在 ${options.minRaiseTo} 到 ${options.maxRaiseTo} 之间`,
          };
        }
        const added = desired - player.currentBet;
        player.chips -= added;
        player.currentBet = desired;
        player.totalHandBet += added;
        this.currentBetToMatch = desired;
        this.minRaiseIncrement = Math.max(this.getBlindInfo(this.handNumber).bigBlind, desired);
        this.raiseVersion += 1;
        this.resetOtherPlayersActed(player.id);
        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        if (player.chips === 0) {
          player.status = 'all_in';
          player.lastAction = { type: 'all_in', amount: desired };
          this.addLog(`${player.nickname} 全端上 ${desired}`, 'action');
        } else {
          player.lastAction = { type: 'bet', amount: desired };
          this.addLog(`${player.nickname} 放饼干 ${desired}`, 'action');
        }
        break;
      }
      case 'raise': {
        if (!options.canRaise) {
          return { ok: false, error: '当前无法再加料' };
        }
        const desired = Math.floor(Number(targetBetAmount));
        if (!Number.isFinite(desired) || desired < options.minRaiseTo || desired > options.maxRaiseTo) {
          return {
            ok: false,
            error: `加料目标饼干数需在 ${options.minRaiseTo} 到 ${options.maxRaiseTo} 之间`,
          };
        }
        const raiseDiff = desired - this.currentBetToMatch;
        const added = desired - player.currentBet;
        player.chips -= added;
        player.currentBet = desired;
        player.totalHandBet += added;
        this.minRaiseIncrement = Math.max(this.minRaiseIncrement, raiseDiff);
        this.currentBetToMatch = desired;
        this.raiseVersion += 1;
        this.resetOtherPlayersActed(player.id);
        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        if (player.chips === 0) {
          player.status = 'all_in';
          player.lastAction = { type: 'all_in', amount: desired };
          this.addLog(`${player.nickname} 加料全端上至 ${desired}`, 'action');
        } else {
          player.lastAction = { type: 'raise', amount: desired };
          this.addLog(`${player.nickname} 再加料至 ${desired}`, 'action');
        }
        break;
      }
      case 'all_in': {
        if (!options.canAllIn) {
          return { ok: false, error: '当前没有剩余饼干' };
        }
        const added = player.chips;
        const newTotal = player.currentBet + added;
        player.chips = 0;
        player.currentBet = newTotal;
        player.totalHandBet += added;
        player.status = 'all_in';
        player.lastAction = { type: 'all_in', amount: newTotal };

        if (newTotal > this.currentBetToMatch) {
          const raiseDiff = newTotal - this.currentBetToMatch;
          const blinds = this.getBlindInfo(this.handNumber);
          const isFullRaise =
            this.currentBetToMatch === 0
              ? newTotal >= blinds.bigBlind
              : raiseDiff >= this.minRaiseIncrement;

          this.currentBetToMatch = newTotal;
          if (isFullRaise) {
            this.minRaiseIncrement = Math.max(this.minRaiseIncrement, raiseDiff);
            this.raiseVersion += 1;
            this.resetOtherPlayersActed(player.id);
          }
          // Note: if NOT a full raise (short all-in), we do NOT increment raiseVersion
          // and do NOT reset hasActedThisStreet — players who already acted can call/fold
          // because their currentBet < currentBetToMatch, but cannot re-raise!
        }

        player.hasActedThisStreet = true;
        player.lastActedRaiseVersion = this.raiseVersion;
        this.addLog(`${player.nickname} 全端上（${newTotal}）`, 'action');
        break;
      }
      default:
        return { ok: false, error: '未知操作类型' };
    }

    this.afterPlayerAction(player.seatIndex!);
    return { ok: true };
  }

  /**
   * Executes the default safe action on turn timeout (check if free, else fold).
   */
  public performTimeoutAction(playerId: string): { ok: boolean; error?: string } {
    const options = this.computeActionOptions(playerId);
    if (!options) return { ok: false, error: '非当前行动玩家' };
    return this.performAction(playerId, options.canCheck ? 'check' : 'fold');
  }

  private resetOtherPlayersActed(actorId: string): void {
    for (const p of this.players.values()) {
      if (p.id !== actorId && p.status === 'active') {
        p.hasActedThisStreet = false;
      }
    }
  }

  private shouldAutoRunout(): boolean {
    const notFolded = this.getNotFoldedPlayers();
    if (notFolded.length < 2) return false;
    const active = notFolded.filter((p) => p.status === 'active');
    if (active.length === 0) return true;
    if (active.length === 1) {
      const lone = active[0];
      const maxOtherBet = Math.max(
        0,
        ...notFolded.filter((p) => p.id !== lone.id).map((p) => p.currentBet)
      );
      return lone.currentBet >= maxOtherBet;
    }
    return false;
  }

  private isBettingRoundComplete(): boolean {
    const active = this.getNotFoldedPlayers().filter((p) => p.status === 'active');
    if (active.length === 0) return true;
    return active.every((p) => p.hasActedThisStreet && p.currentBet === this.currentBetToMatch);
  }

  private afterPlayerAction(actorSeat: number): void {
    const notFolded = this.getNotFoldedPlayers();
    if (notFolded.length === 1) {
      this.resolveByFold(notFolded[0]);
      return;
    }

    if (this.shouldAutoRunout()) {
      this.turnPlayerId = null;
      this.autoRunoutPending = true;
      return;
    }

    if (this.isBettingRoundComplete()) {
      this.advanceStreet();
      return;
    }

    // Find next active player clockwise who still needs to act (either hasn't acted or hasn't matched currentBet)
    const active = Array.from(this.players.values())
      .filter((p) => p.seatIndex !== null && p.status === 'active')
      .sort((a, b) => a.seatIndex! - b.seatIndex!);

    const ordered = [
      ...active.filter((p) => p.seatIndex! > actorSeat),
      ...active.filter((p) => p.seatIndex! <= actorSeat),
    ];

    const next = ordered.find(
      (p) => !p.hasActedThisStreet || p.currentBet < this.currentBetToMatch
    );

    if (next) {
      this.turnPlayerId = next.id;
    } else {
      this.advanceStreet();
    }
  }

  /**
   * Advances one street during normal play or stepped auto-runout.
   */
  public stepAutoRunout(): boolean {
    if (!this.autoRunoutPending || this.phase !== 'playing') return false;
    if (this.street === 'river') {
      this.autoRunoutPending = false;
      this.resolveShowdown();
      return false;
    }
    this.dealNextCommunityStreet();
    return true;
  }

  /**
   * Synchronously completes all remaining streets to showdown (useful for tests or instant finish).
   */
  public runoutToShowdown(): void {
    while (this.autoRunoutPending && this.phase === 'playing') {
      this.stepAutoRunout();
    }
  }

  private dealNextCommunityStreet(): void {
    // Reset per-street bets & flags
    for (const p of this.players.values()) {
      p.currentBet = 0;
      p.hasActedThisStreet = false;
      p.lastActedRaiseVersion = 0;
      if (p.status === 'active') {
        p.lastAction = undefined;
      }
    }
    this.currentBetToMatch = 0;
    this.minRaiseIncrement = this.getBlindInfo(this.handNumber).bigBlind;
    this.raiseVersion = 1;

    if (this.street === 'preflop') {
      // Burn 1 card + deal 3 flop cards
      this.deck.pop();
      const flop = [this.deck.pop()!, this.deck.pop()!, this.deck.pop()!];
      this.communityCards.push(...flop);
      this.street = 'flop';
      this.addLog(`第一炉出锅：${flop.map(formatCard).join(' ')}`, 'deal');
    } else if (this.street === 'flop') {
      this.deck.pop();
      const turn = this.deck.pop()!;
      this.communityCards.push(turn);
      this.street = 'turn';
      this.addLog(`第二炉加料：${formatCard(turn)}`, 'deal');
    } else if (this.street === 'turn') {
      this.deck.pop();
      const river = this.deck.pop()!;
      this.communityCards.push(river);
      this.street = 'river';
      this.addLog(`终炉出锅：${formatCard(river)}`, 'deal');
    }
  }

  private advanceStreet(): void {
    if (this.street === 'river') {
      this.resolveShowdown();
      return;
    }

    this.dealNextCommunityStreet();

    if (this.shouldAutoRunout()) {
      this.turnPlayerId = null;
      this.autoRunoutPending = true;
      return;
    }

    // Post-flop first to act: first active player clockwise after Dealer button
    // (In Heads-Up, Dealer = SB, so clockwise after Dealer is BB!)
    const firstActor = this.findNextActivePlayerAfterSeat(this.dealerSeatIndex);
    if (firstActor) {
      this.turnPlayerId = firstActor.id;
    } else {
      this.turnPlayerId = null;
      this.autoRunoutPending = true;
    }
  }

  private resolveByFold(winner: InternalPlayer): void {
    this.turnPlayerId = null;
    this.autoRunoutPending = false;
    this.foldWinnerId = winner.id;

    const inHand = this.getInHandPlayers();
    const { pots, uncalledRefunds } = calculatePots(
      inHand.map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        seatIndex: p.seatIndex!,
        totalHandBet: p.totalHandBet,
        folded: p.status === 'folded',
      }))
    );

    // Return uncalled chips directly
    for (const [pid, refund] of uncalledRefunds.entries()) {
      const p = this.players.get(pid);
      if (p) p.chips += refund;
    }

    const totalPotWon = pots.reduce((sum, pot) => sum + pot.amount, 0);
    winner.chips += totalPotWon;
    winner.wonAmount = totalPotWon;
    winner.handsWon += 1;

    const payouts =
      totalPotWon > 0
        ? [
            {
              potIndex: 0,
              amount: totalPotWon,
              winnerIds: [winner.id],
              winnerNames: [winner.nickname],
            },
          ]
        : [];

    this.addLog(`${winner.nickname} 抱走共享盘 ${totalPotWon} 块饼干（其余玩家不要了）`, 'win');
    this.finalizeHandResult(true, payouts, [winner.id]);
  }

  private resolveShowdown(): void {
    this.street = 'showdown';
    this.turnPlayerId = null;
    this.autoRunoutPending = false;
    this.foldWinnerId = null;

    const inHand = this.getInHandPlayers();
    const notFolded = this.getNotFoldedPlayers();

    // Reveal all non-folded players' hole cards at showdown
    const evaluatedHands = new Map<string, EvaluatedHand>();
    for (const p of notFolded) {
      this.revealedPlayerIds.add(p.id);
      const evalHand = evaluateBestHand([...p.holeCards, ...this.communityCards]);
      p.evaluatedHand = evalHand;
      evaluatedHands.set(p.id, evalHand);
    }

    const { pots, uncalledRefunds } = calculatePots(
      inHand.map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        seatIndex: p.seatIndex!,
        totalHandBet: p.totalHandBet,
        folded: p.status === 'folded',
      }))
    );

    // Return strictly uncalled chips directly
    for (const [pid, refund] of uncalledRefunds.entries()) {
      const p = this.players.get(pid);
      if (p) p.chips += refund;
    }

    const playerMeta = new Map<string, { nickname: string; seatIndex: number }>();
    for (const p of inHand) {
      playerMeta.set(p.id, { nickname: p.nickname, seatIndex: p.seatIndex! });
    }

    const { payouts, winningsByPlayer } = distributePots({
      pots,
      evaluatedHands,
      playerMeta,
      dealerSeatIndex: this.dealerSeatIndex,
      maxSeats: this.config.maxPlayers,
    });

    const winnerIds = new Set<string>();
    for (const [pid, won] of winningsByPlayer.entries()) {
      const p = this.players.get(pid);
      if (p && won > 0) {
        p.chips += won;
        p.wonAmount = (p.wonAmount ?? 0) + won;
        p.handsWon += 1;
        winnerIds.add(pid);
      }
    }

    for (const payout of payouts) {
      const potLabel = payout.potIndex === 0 ? '主盘' : `分盘${payout.potIndex}`;
      const handText = payout.handLabelZh ? `（${payout.handLabelZh}）` : '';
      this.addLog(
        `${payout.winnerNames.join('、')} 抱走${potLabel} ${payout.amount} 块饼干${handText}`,
        'win'
      );
    }

    this.finalizeHandResult(false, payouts, Array.from(winnerIds));
  }

  private finalizeHandResult(
    endedByFold: boolean,
    payouts: HandResultSummary['payouts'],
    winnerIds: string[]
  ): void {
    const bustedPlayerIds: string[] = [];
    const bustedPlayerNames: string[] = [];

    // Move zero-chip seated players to busted spectator state
    for (const p of this.players.values()) {
      if (p.seatIndex !== null && p.chips <= 0) {
        p.chips = 0;
        p.lastSeatIndex = p.seatIndex;
        p.seatIndex = null;
        p.status = 'busted';
        bustedPlayerIds.push(p.id);
        bustedPlayerNames.push(p.nickname);
        this.addLog(`${p.nickname} 饼干吃光了，自动退出观战`, 'system');
      } else if (p.seatIndex !== null && p.chips > 0) {
        p.currentBet = 0;
      }
    }

    this.lastHandResult = {
      handNumber: this.handNumber,
      endedByFold,
      payouts,
      winnerIds,
      bustedPlayerIds,
      bustedPlayerNames,
    };

    this.phase = 'hand_result';
  }

  /**
   * Optional voluntary reveal for fold winner.
   */
  public showFoldWinnerCards(playerId: string): boolean {
    if (this.phase !== 'hand_result' || this.foldWinnerId !== playerId) return false;
    this.revealedPlayerIds.add(playerId);
    const p = this.players.get(playerId);
    if (p) {
      this.addLog(`${p.nickname} 晒出了私藏卡：${p.holeCards.map(formatCard).join(' ')}`, 'system');
    }
    return true;
  }

  public finishGame(reason?: string): void {
    this.phase = 'finished';
    this.turnPlayerId = null;
    this.autoRunoutPending = false;
    if (reason) {
      this.addLog(`本场结束：${reason}`, 'system');
    }

    const entries: SettlementEntry[] = Array.from(this.players.values())
      .filter((p) => p.totalBuyIn > 0)
      .map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        finalChips: p.chips,
        totalBuyIn: p.totalBuyIn,
        netProfit: p.chips - p.totalBuyIn,
        rebuyCount: p.rebuyCount,
        handsWon: p.handsWon,
      }))
      .sort((a, b) => {
        if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
        return b.finalChips - a.finalChips;
      });

    this.settlement = entries;
  }

  /**
   * Host resets room back to lobby for a fresh game with same players and config.
   */
  public resetForNewGame(hostId: string, newConfig?: Partial<RoomConfig>): { ok: boolean; error?: string } {
    const host = this.players.get(hostId);
    if (!host || !host.isHost) {
      return { ok: false, error: '只有房主可以重新开局' };
    }
    if (newConfig) {
      this.config = validateRoomConfig({ ...this.config, ...newConfig });
    }

    this.phase = 'lobby';
    this.street = 'preflop';
    this.handNumber = 0;
    this.dealerSeatIndex = -1;
    this.smallBlindSeatIndex = -1;
    this.bigBlindSeatIndex = -1;
    this.communityCards = [];
    this.currentBetToMatch = 0;
    this.minRaiseIncrement = 0;
    this.turnPlayerId = null;
    this.autoRunoutPending = false;
    this.lastHandResult = null;
    this.settlement = null;
    this.revealedPlayerIds.clear();
    this.foldWinnerId = null;

    // Re-seat connected players cleanly
    let nextSeat = 0;
    for (const p of this.players.values()) {
      p.currentBet = 0;
      p.totalHandBet = 0;
      p.holeCards = [];
      p.hasActedThisStreet = false;
      p.lastActedRaiseVersion = 0;
      p.lastAction = undefined;
      p.evaluatedHand = undefined;
      p.wonAmount = undefined;
      p.pendingRebuyAmount = 0;
      p.pendingJoinSeat = null;
      p.rebuyCount = 0;
      p.handsWon = 0;

      if (p.connected && nextSeat < this.config.maxPlayers) {
        p.seatIndex = nextSeat;
        p.lastSeatIndex = nextSeat;
        p.chips = this.config.initialChips;
        p.totalBuyIn = this.config.initialChips;
        p.status = 'waiting';
        nextSeat += 1;
      } else {
        p.seatIndex = null;
        p.chips = 0;
        p.totalBuyIn = 0;
        p.status = 'spectating';
      }
    }

    this.addLog('房主重置了房间，准备开始新一局！', 'system');
    return { ok: true };
  }

  public getCurrentPotsForDisplay(): { potTotal: number; pots: PotSlice[] } {
    if (this.phase === 'lobby' || this.phase === 'finished' || this.phase === 'paused_for_rebuy') {
      return { potTotal: 0, pots: [] };
    }
    const inHand = this.getInHandPlayers();
    const { pots, uncalledRefunds } = calculatePots(
      inHand.map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        seatIndex: p.seatIndex!,
        totalHandBet: p.totalHandBet,
        folded: p.status === 'folded',
      }))
    );

    const potTotal =
      pots.reduce((s, p) => s + p.amount, 0) +
      Array.from(uncalledRefunds.values()).reduce((s, v) => s + v, 0);

    return { potTotal, pots };
  }

  /**
   * Builds a sanitized state view tailored to a specific viewer (anti-cheat: hides other players' unrevealed hole cards).
   */
  public getStateViewForPlayer(
    viewerId: string,
    extras?: { turnDeadline?: number | null; autoNextHandAt?: number | null }
  ): RoomStateView {
    const blinds = this.getBlindInfo(Math.max(1, this.handNumber));
    const { potTotal, pots } = this.getCurrentPotsForDisplay();

    const players: PlayerView[] = Array.from(this.players.values()).map((p) => {
      const canSeeCards =
        p.holeCards.length > 0 &&
        (p.id === viewerId || this.revealedPlayerIds.has(p.id));

      return {
        id: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        isHost: p.isHost,
        connected: p.connected,
        seatIndex: p.seatIndex,
        chips: p.chips,
        totalBuyIn: p.totalBuyIn,
        rebuyCount: p.rebuyCount,
        pendingRebuyAmount: p.pendingRebuyAmount,
        pendingJoinSeat: p.pendingJoinSeat,
        status: p.status,
        currentBet: p.currentBet,
        totalHandBet: p.totalHandBet,
        holeCards: canSeeCards ? p.holeCards : null,
        hasCards: p.holeCards.length > 0 && p.status !== 'folded',
        lastAction: p.lastAction,
        isDealer: this.phase !== 'lobby' && p.seatIndex !== null && p.seatIndex === this.dealerSeatIndex,
        isSmallBlind:
          this.phase !== 'lobby' && p.seatIndex !== null && p.seatIndex === this.smallBlindSeatIndex,
        isBigBlind:
          this.phase !== 'lobby' && p.seatIndex !== null && p.seatIndex === this.bigBlindSeatIndex,
        isTurn: this.phase === 'playing' && this.turnPlayerId === p.id,
        evaluatedHand: this.revealedPlayerIds.has(p.id) ? p.evaluatedHand : undefined,
        wonAmount: p.wonAmount,
      };
    });

    return {
      roomCode: this.roomCode,
      config: this.config,
      phase: this.phase,
      street: this.street,
      handNumber: this.handNumber,
      currentSmallBlind: blinds.smallBlind,
      currentBigBlind: blinds.bigBlind,
      handsUntilBlindUp: blinds.handsUntilBlindUp,
      nextSmallBlind: blinds.nextSmallBlind,
      nextBigBlind: blinds.nextBigBlind,
      communityCards: this.communityCards,
      potTotal,
      pots,
      currentBetToMatch: this.currentBetToMatch,
      minRaiseIncrement: this.minRaiseIncrement,
      turnPlayerId: this.turnPlayerId,
      turnDeadline: extras?.turnDeadline ?? null,
      players,
      selfId: viewerId,
      myActions: this.computeActionOptions(viewerId),
      lastHandResult: this.lastHandResult,
      settlement: this.settlement,
      logs: this.logs.slice(-50),
      chatMessages: this.chatMessages.slice(-60),
      autoNextHandAt: extras?.autoNextHandAt ?? null,
      canShowCards:
        this.phase === 'hand_result' &&
        this.foldWinnerId === viewerId &&
        !this.revealedPlayerIds.has(viewerId),
    };
  }
}
