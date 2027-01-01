import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PlayerActionType,
  RoomConfig,
  RoomStateView,
  VoiceSendPayload,
} from '@shared/types';
import { HomePage } from './pages/HomePage';
import { RoomPage } from './pages/RoomPage';
import {
  extractRoomCodeFromLocation,
  getRoomTransport,
  IS_P2P_MODE,
} from './transport';
import type { HostStatusInfo } from './transport/types';
import { clearRoomToken, getRoomToken, saveRoomToken } from './utils/session';
import { voicePlayer } from './utils/voice';

export default function App() {
  const [urlRoomCode, setUrlRoomCode] = useState<string | null>(() =>
    extractRoomCodeFromLocation()
  );
  const [roomState, setRoomState] = useState<RoomStateView | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hostStatus, setHostStatus] = useState<HostStatusInfo>({
    offline: false,
    closed: false,
  });

  const activeRoomRef = useRef<string | null>(null);
  const selfIdRef = useRef<string>('');
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMessage(null), 2600);
  }, []);

  const navigateToRoom = useCallback((code: string) => {
    const upper = code.toUpperCase();
    activeRoomRef.current = upper;
    setUrlRoomCode(upper);
    if (IS_P2P_MODE) {
      const url = new URL(window.location.href);
      url.searchParams.set('room', upper);
      window.history.pushState(null, '', url.toString());
    } else {
      const targetPath = `/room/${upper}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  }, []);

  const navigateHome = useCallback(() => {
    activeRoomRef.current = null;
    setUrlRoomCode(null);
    setRoomState(null);
    setErrorMessage(null);
    setHostStatus({ offline: false, closed: false });
    if (IS_P2P_MODE) {
      const url = new URL(window.location.href);
      url.searchParams.delete('room');
      window.history.pushState(null, '', url.toString());
    } else if (window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
    }
  }, []);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const code = extractRoomCodeFromLocation();
      setUrlRoomCode(code);
      if (!code) {
        getRoomTransport().leaveRoom();
        activeRoomRef.current = null;
        setRoomState(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Subscribe to transport room state & automatic mobile reconnect
  useEffect(() => {
    const transport = getRoomTransport();

    const offState = transport.onState((state) => {
      setRoomState(state);
      activeRoomRef.current = state.roomCode;
      selfIdRef.current = state.selfId;
      setConnecting(false);
      setReconnecting(false);
      setActionPending(false);
    });

    const offHostStatus = transport.onHostStatus((status) => {
      setHostStatus(status);
    });

    const offVoice = transport.onVoiceClip((clip) => {
      voicePlayer.handleIncomingClip(clip, selfIdRef.current);
    });

    const offReconnect = transport.onReconnectNeeded(() => {
      const targetCode = activeRoomRef.current || extractRoomCodeFromLocation();
      if (!targetCode) return;
      const savedToken = getRoomToken(targetCode);
      if (!savedToken) return;

      setReconnecting(true);
      transport
        .reconnectRoom({ roomCode: targetCode, sessionToken: savedToken })
        .then((res) => {
          setReconnecting(false);
          if (!res.ok) {
            clearRoomToken(targetCode);
            setRoomState(null);
            activeRoomRef.current = null;
          }
        })
        .catch(() => {
          setReconnecting(false);
        });
    });

    return () => {
      offState();
      offHostStatus();
      offVoice();
      offReconnect();
    };
  }, []);

  const handleCreateRoom = async (nickname: string, avatar: string, config: RoomConfig) => {
    setConnecting(true);
    setErrorMessage(null);
    const res = await getRoomTransport().createRoom({ nickname, avatar, config });
    setConnecting(false);
    if (!res.ok || !res.roomCode || !res.sessionToken) {
      setErrorMessage(res.error || '创建房间失败，请稍后重试');
      return;
    }
    saveRoomToken(res.roomCode, res.sessionToken);
    navigateToRoom(res.roomCode);
  };

  const handleJoinRoom = async (roomCode: string, nickname: string, avatar: string) => {
    setConnecting(true);
    setErrorMessage(null);
    const existingToken = getRoomToken(roomCode);
    const res = await getRoomTransport().joinRoom({
      roomCode,
      nickname,
      avatar,
      sessionToken: existingToken ?? undefined,
    });
    setConnecting(false);
    if (!res.ok || !res.roomCode || !res.sessionToken) {
      setErrorMessage(res.error || '加入房间失败');
      return;
    }
    saveRoomToken(res.roomCode, res.sessionToken);
    navigateToRoom(res.roomCode);
  };

  const handleStartGame = async () => {
    setActionPending(true);
    const res = await getRoomTransport().startGame();
    setActionPending(false);
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleNextHand = async () => {
    const res = await getRoomTransport().nextHand();
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleAction = async (action: PlayerActionType, amount?: number) => {
    setActionPending(true);
    const res = await getRoomTransport().performAction({ action, amount });
    setActionPending(false);
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleSit = async () => {
    const res = await getRoomTransport().sit();
    if (!res.ok && res.error) showToast(res.error);
    else showToast('已申请入座');
  };

  const handleStand = async () => {
    const res = await getRoomTransport().stand();
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleRebuy = async (targetPlayerId: string, amount: number) => {
    const res = await getRoomTransport().rebuy({ targetPlayerId, amount });
    if (!res.ok && res.error) showToast(res.error);
    else showToast('已成功补充饼干！');
  };

  const handleEndGame = async () => {
    const res = await getRoomTransport().endGame();
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleResetGame = async () => {
    const res = await getRoomTransport().resetGame();
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleShowCards = async () => {
    const res = await getRoomTransport().showCards();
    if (res.ok) showToast('已向全桌晒出私藏卡');
  };

  const handleSendChat = async (text: string) => {
    const res = await getRoomTransport().sendChat(text);
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleSendVoice = async (payload: VoiceSendPayload) => {
    const res = await getRoomTransport().sendVoice(payload);
    if (!res.ok && res.error) showToast(res.error);
  };

  const handleCheckConnection = () => {
    getRoomTransport().checkConnection();
    showToast('正在重新检测房主连接…');
  };

  const handleLeaveRoom = () => {
    getRoomTransport().leaveRoom();
    navigateHome();
  };

  if (reconnecting && !roomState) {
    return (
      <div className="h-dvh w-full flex flex-col items-center justify-center bg-[#EAF5F0] text-slate-700 gap-3">
        <div className="h-10 w-10 rounded-full border-4 border-emerald-200 border-t-emerald-500 animate-spin" />
        <p className="text-sm font-bold">正在为你自动重连烘焙桌…</p>
      </div>
    );
  }

  if (roomState) {
    return (
      <RoomPage
        room={roomState}
        actionPending={actionPending}
        toastMessage={toastMessage}
        hostStatus={hostStatus}
        onStartGame={handleStartGame}
        onNextHand={handleNextHand}
        onAction={handleAction}
        onSit={handleSit}
        onStand={handleStand}
        onRebuy={handleRebuy}
        onEndGame={handleEndGame}
        onResetGame={handleResetGame}
        onShowCards={handleShowCards}
        onSendChat={handleSendChat}
        onSendVoice={handleSendVoice}
        onCheckConnection={handleCheckConnection}
        onShowToast={showToast}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  return (
    <HomePage
      initialJoinCode={urlRoomCode}
      connecting={connecting}
      errorMessage={errorMessage}
      onCreateRoom={handleCreateRoom}
      onJoinRoom={handleJoinRoom}
    />
  );
}
