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

export interface SimpleAck {
  ok: boolean;
  error?: string;
}

export interface HostStatusInfo {
  offline: boolean;
  closed: boolean;
  reason?: string;
}

export interface RoomTransport {
  readonly mode: 'socket' | 'p2p';
  onState(listener: (state: RoomStateView) => void): () => void;
  onReconnectNeeded(listener: () => void): () => void;
  onHostStatus(listener: (status: HostStatusInfo) => void): () => void;
  onVoiceClip(listener: (clip: VoiceClipEvent) => void): () => void;
  createRoom(payload: CreateRoomPayload): Promise<RoomAuthResponse>;
  joinRoom(payload: JoinRoomPayload): Promise<RoomAuthResponse>;
  reconnectRoom(payload: ReconnectPayload): Promise<RoomAuthResponse>;
  startGame(): Promise<SimpleAck>;
  nextHand(): Promise<SimpleAck>;
  performAction(payload: PlayerActionPayload): Promise<SimpleAck>;
  sit(preferredSeat?: number): Promise<SimpleAck>;
  stand(): Promise<SimpleAck>;
  rebuy(payload: RebuyPayload): Promise<SimpleAck>;
  endGame(): Promise<SimpleAck>;
  resetGame(newConfig?: Partial<RoomConfig>): Promise<SimpleAck>;
  showCards(): Promise<{ ok: boolean }>;
  sendChat(text: string): Promise<SimpleAck>;
  sendVoice(payload: VoiceSendPayload): Promise<SimpleAck>;
  checkConnection(): void;
  leaveRoom(): void;
}
