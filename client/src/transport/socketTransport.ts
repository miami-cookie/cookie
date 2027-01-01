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
import { getSocket } from '../utils/socket';
import type { HostStatusInfo, RoomTransport, SimpleAck } from './types';

function emitWithAck<T>(event: string, ...args: unknown[]): Promise<T> {
  return new Promise((resolve) => {
    getSocket().emit(event, ...args, (res: T) => resolve(res));
  });
}

export class SocketRoomTransport implements RoomTransport {
  public readonly mode = 'socket' as const;

  public onState(listener: (state: RoomStateView) => void): () => void {
    const socket = getSocket();
    socket.on('room:state', listener);
    return () => {
      socket.off('room:state', listener);
    };
  }

  public onReconnectNeeded(listener: () => void): () => void {
    const socket = getSocket();
    socket.on('connect', listener);
    if (socket.connected) {
      queueMicrotask(listener);
    }
    return () => {
      socket.off('connect', listener);
    };
  }

  public onHostStatus(listener: (status: HostStatusInfo) => void): () => void {
    const socket = getSocket();
    const onDisconnect = () => {
      listener({ offline: true, closed: false, reason: '与服务器连接暂时断开，正在尝试重连…' });
    };
    const onConnect = () => {
      listener({ offline: false, closed: false });
    };
    socket.on('disconnect', onDisconnect);
    socket.on('connect', onConnect);
    return () => {
      socket.off('disconnect', onDisconnect);
      socket.off('connect', onConnect);
    };
  }

  public onVoiceClip(listener: (clip: VoiceClipEvent) => void): () => void {
    const socket = getSocket();
    socket.on('room:voice', listener);
    return () => {
      socket.off('room:voice', listener);
    };
  }

  public createRoom(payload: CreateRoomPayload): Promise<RoomAuthResponse> {
    return emitWithAck<RoomAuthResponse>('room:create', payload);
  }

  public joinRoom(payload: JoinRoomPayload): Promise<RoomAuthResponse> {
    return emitWithAck<RoomAuthResponse>('room:join', payload);
  }

  public reconnectRoom(payload: ReconnectPayload): Promise<RoomAuthResponse> {
    return emitWithAck<RoomAuthResponse>('room:reconnect', payload);
  }

  public startGame(): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:start');
  }

  public nextHand(): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:next_hand');
  }

  public performAction(payload: PlayerActionPayload): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('game:action', payload);
  }

  public sit(preferredSeat?: number): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:sit', preferredSeat);
  }

  public stand(): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:stand');
  }

  public rebuy(payload: RebuyPayload): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:rebuy', payload);
  }

  public endGame(): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:end_game');
  }

  public resetGame(newConfig?: Partial<RoomConfig>): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:reset_game', newConfig);
  }

  public showCards(): Promise<{ ok: boolean }> {
    return emitWithAck<{ ok: boolean }>('room:show_cards');
  }

  public sendChat(text: string): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:chat', text);
  }

  public sendVoice(payload: VoiceSendPayload): Promise<SimpleAck> {
    return emitWithAck<SimpleAck>('room:voice', payload);
  }

  public checkConnection(): void {
    const socket = getSocket();
    if (!socket.connected) {
      socket.connect();
    }
  }

  public leaveRoom(): void {
    getSocket().emit('room:leave');
  }
}
