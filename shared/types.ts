export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  rank: Rank;
  suit: Suit;
}

export type HandCategory =
  | 'high_card'
  | 'one_pair'
  | 'two_pair'
  | 'three_of_a_kind'
  | 'straight'
  | 'flush'
  | 'full_house'
  | 'four_of_a_kind'
  | 'straight_flush'
  | 'royal_flush';

export interface EvaluatedHand {
  category: HandCategory;
  categoryRank: number; // 0 (high_card) .. 9 (royal_flush)
  labelZh: string;
  bestFive: Card[];
  tiebreakers: number[];
  score: number;
}

export type BlindMode = 'fixed' | 'escalating';

export interface RoomConfig {
  roomName: string;
  maxPlayers: number; // 2..9, default 9
  initialChips: number; // default 1000
  smallBlind: number; // default 10
  bigBlind: number; // default 20
  blindMode: BlindMode; // 'fixed' | 'escalating'
  blindIntervalHands: number; // hands per blind double when escalating
  totalHands: number | null; // null = unlimited
  allowHostRebuy: boolean; // default true
  turnTimeoutSec: number; // 0 = no limit
}

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  roomName: '一起吃饼干',
  maxPlayers: 9,
  initialChips: 520,
  smallBlind: 5,
  bigBlind: 10,
  blindMode: 'fixed',
  blindIntervalHands: 10,
  totalHands: 20,
  allowHostRebuy: true,
  turnTimeoutSec: 0,
};

export type RoomPhase =
  | 'lobby'
  | 'playing'
  | 'hand_result'
  | 'paused_for_rebuy'
  | 'finished';

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';

export type PlayerStatus =
  | 'waiting'
  | 'active'
  | 'folded'
  | 'all_in'
  | 'busted'
  | 'spectating';

export type PlayerActionType =
  | 'fold'
  | 'check'
  | 'call'
  | 'bet'
  | 'raise'
  | 'all_in';

export interface PlayerLastAction {
  type: PlayerActionType | 'post_sb' | 'post_bb';
  amount?: number;
}

export interface PlayerView {
  id: string;
  nickname: string;
  avatar: string;
  isHost: boolean;
  connected: boolean;
  seatIndex: number | null;
  chips: number;
  totalBuyIn: number;
  rebuyCount: number;
  pendingRebuyAmount: number;
  pendingJoinSeat: number | null;
  status: PlayerStatus;
  currentBet: number;
  totalHandBet: number;
  holeCards: Card[] | null;
  hasCards: boolean;
  lastAction?: PlayerLastAction;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  isTurn: boolean;
  evaluatedHand?: EvaluatedHand;
  wonAmount?: number;
}

export interface PotSlice {
  amount: number;
  eligiblePlayerIds: string[];
}

export interface PotPayout {
  potIndex: number;
  amount: number;
  winnerIds: string[];
  winnerNames: string[];
  handLabelZh?: string;
  bestFive?: Card[];
}

export interface HandResultSummary {
  handNumber: number;
  endedByFold: boolean;
  payouts: PotPayout[];
  winnerIds: string[];
  bustedPlayerIds: string[];
  bustedPlayerNames: string[];
}

export interface SettlementEntry {
  playerId: string;
  nickname: string;
  avatar: string;
  finalChips: number;
  totalBuyIn: number;
  netProfit: number;
  rebuyCount: number;
  handsWon: number;
}

export interface ActionOptions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canBet: boolean;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  canAllIn: boolean;
  allInAmount: number;
}

export interface ActionLogEntry {
  id: string;
  timestamp: number;
  handNumber: number;
  text: string;
  type: 'system' | 'action' | 'deal' | 'win' | 'rebuy';
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  audioDurationSec?: number;
  timestamp: number;
}

export interface VoiceClipEvent {
  messageId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  audioDataUrl: string;
  durationSec: number;
  timestamp: number;
}

export interface VoiceSendPayload {
  audioDataUrl: string;
  durationSec: number;
}

export interface RoomStateView {
  roomCode: string;
  config: RoomConfig;
  phase: RoomPhase;
  street: Street;
  handNumber: number;
  currentSmallBlind: number;
  currentBigBlind: number;
  handsUntilBlindUp: number | null;
  nextSmallBlind: number | null;
  nextBigBlind: number | null;
  communityCards: Card[];
  potTotal: number;
  pots: PotSlice[];
  currentBetToMatch: number;
  minRaiseIncrement: number;
  turnPlayerId: string | null;
  turnDeadline: number | null;
  players: PlayerView[];
  selfId: string;
  myActions: ActionOptions | null;
  lastHandResult: HandResultSummary | null;
  settlement: SettlementEntry[] | null;
  logs: ActionLogEntry[];
  chatMessages: ChatMessage[];
  autoNextHandAt: number | null;
  canShowCards: boolean;
}

export interface CreateRoomPayload {
  nickname: string;
  avatar: string;
  config: RoomConfig;
}

export interface JoinRoomPayload {
  roomCode: string;
  nickname: string;
  avatar: string;
  sessionToken?: string;
}

export interface ReconnectPayload {
  roomCode: string;
  sessionToken: string;
}

export interface PlayerActionPayload {
  action: PlayerActionType;
  amount?: number; // target total street bet for bet/raise
}

export interface RebuyPayload {
  targetPlayerId: string;
  amount: number;
}

export interface RoomAuthResponse {
  ok: boolean;
  error?: string;
  roomCode?: string;
  playerId?: string;
  sessionToken?: string;
}

export const AVATAR_PRESETS = [
  '🦊',
  '🐼',
  '🐱',
  '🐶',
  '🐰',
  '🦁',
  '🐸',
  '🐨',
  '🦄',
  '🐙',
  '🐧',
  '🐯',
] as const;

export const HAND_CATEGORY_LABELS_ZH: Record<HandCategory, string> = {
  high_card: '单块比大',
  one_pair: '一对曲奇',
  two_pair: '双对拼盘',
  three_of_a_kind: '三连曲奇',
  straight: '阶梯连号',
  flush: '纯享同口味',
  full_house: '三加二礼盒',
  four_of_a_kind: '四连曲奇',
  straight_flush: '同味连号礼盒',
  royal_flush: '至尊同味礼盒',
};
