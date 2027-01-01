import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type {
  Card,
  ChatMessage,
  PlayerActionType,
  PlayerView,
  RoomStateView,
  VoiceSendPayload,
} from '@shared/types';
import {
  ArrowLeft,
  BookOpen,
  Coins,
  Crown,
  Eye,
  MessageCircle,
  Mic,
  Play,
  RefreshCw,
  ScrollText,
  Send,
  Share2,
  SkipForward,
  Sparkles,
  Square,
  UserPlus,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import type { HostStatusInfo } from '../transport/types';
import { ActionBar } from '../components/ActionBar';
import { ChatPanel } from '../components/ChatPanel';
import { HostControlModal } from '../components/HostControlModal';
import { PlayingCard } from '../components/PlayingCard';
import { RulesModal } from '../components/RulesModal';
import { SeatNode } from '../components/SeatNode';
import { SettlementModal } from '../components/SettlementModal';
import { ShareModal } from '../components/ShareModal';
import { TableLogDrawer } from '../components/TableLogDrawer';
import { IS_P2P_MODE } from '../transport';
import { soundEngine } from '../utils/sound';
import {
  MAX_VOICE_SECONDS,
  voicePlayer,
  voiceRecorder,
  type PlayingVoiceInfo,
} from '../utils/voice';

// Clockwise visual coordinates (%) for opponent seats around the oval felt
const OPPONENT_LAYOUTS: Record<number, Array<{ x: number; y: number }>> = {
  1: [{ x: 50, y: 11 }],
  2: [
    { x: 24, y: 13 },
    { x: 76, y: 13 },
  ],
  3: [
    { x: 11, y: 46 },
    { x: 50, y: 9 },
    { x: 89, y: 46 },
  ],
  4: [
    { x: 11, y: 58 },
    { x: 24, y: 11 },
    { x: 76, y: 11 },
    { x: 89, y: 58 },
  ],
  5: [
    { x: 11, y: 66 },
    { x: 14, y: 21 },
    { x: 50, y: 8 },
    { x: 86, y: 21 },
    { x: 89, y: 66 },
  ],
  6: [
    { x: 11, y: 70 },
    { x: 12, y: 28 },
    { x: 34, y: 8 },
    { x: 66, y: 8 },
    { x: 88, y: 28 },
    { x: 89, y: 70 },
  ],
  7: [
    { x: 11, y: 74 },
    { x: 10, y: 39 },
    { x: 22, y: 12 },
    { x: 50, y: 7 },
    { x: 78, y: 12 },
    { x: 90, y: 39 },
    { x: 89, y: 74 },
  ],
  8: [
    { x: 11, y: 76 },
    { x: 10, y: 44 },
    { x: 16, y: 17 },
    { x: 37, y: 7 },
    { x: 63, y: 7 },
    { x: 84, y: 17 },
    { x: 90, y: 44 },
    { x: 89, y: 76 },
  ],
};

// When viewer is spectating, arrange all seated players around the full oval including bottom
const SPECTATOR_FULL_LAYOUTS: Record<number, Array<{ x: number; y: number }>> = {
  1: [{ x: 50, y: 82 }],
  2: [
    { x: 50, y: 82 },
    { x: 50, y: 14 },
  ],
  3: [
    { x: 50, y: 82 },
    { x: 22, y: 20 },
    { x: 78, y: 20 },
  ],
  4: [
    { x: 50, y: 84 },
    { x: 14, y: 48 },
    { x: 50, y: 12 },
    { x: 86, y: 48 },
  ],
  5: [
    { x: 50, y: 84 },
    { x: 14, y: 58 },
    { x: 25, y: 14 },
    { x: 75, y: 14 },
    { x: 86, y: 58 },
  ],
  6: [
    { x: 50, y: 85 },
    { x: 13, y: 62 },
    { x: 16, y: 22 },
    { x: 50, y: 10 },
    { x: 84, y: 22 },
    { x: 87, y: 62 },
  ],
  7: [
    { x: 50, y: 86 },
    { x: 13, y: 66 },
    { x: 14, y: 28 },
    { x: 35, y: 10 },
    { x: 65, y: 10 },
    { x: 86, y: 28 },
    { x: 87, y: 66 },
  ],
  8: [
    { x: 50, y: 86 },
    { x: 13, y: 68 },
    { x: 12, y: 36 },
    { x: 26, y: 12 },
    { x: 50, y: 9 },
    { x: 74, y: 12 },
    { x: 88, y: 36 },
    { x: 87, y: 68 },
  ],
  9: [
    { x: 50, y: 86 },
    { x: 13, y: 70 },
    { x: 11, y: 40 },
    { x: 22, y: 14 },
    { x: 40, y: 9 },
    { x: 60, y: 9 },
    { x: 78, y: 14 },
    { x: 89, y: 40 },
    { x: 87, y: 70 },
  ],
};

function cardInList(card: Card, list?: Card[]): boolean {
  if (!list) return false;
  return list.some((c) => c.rank === card.rank && c.suit === card.suit);
}

interface RoomPageProps {
  room: RoomStateView;
  actionPending: boolean;
  toastMessage: string | null;
  hostStatus: HostStatusInfo;
  onStartGame: () => void;
  onNextHand: () => void;
  onAction: (action: PlayerActionType, amount?: number) => void;
  onSit: () => void;
  onStand: () => void;
  onRebuy: (targetPlayerId: string, amount: number) => void;
  onEndGame: () => void;
  onResetGame: () => void;
  onShowCards: () => void;
  onSendChat: (text: string) => void;
  onSendVoice: (payload: VoiceSendPayload) => void;
  onCheckConnection: () => void;
  onShowToast: (msg: string) => void;
  onLeaveRoom: () => void;
}

export function RoomPage({
  room,
  actionPending,
  toastMessage,
  hostStatus,
  onStartGame,
  onNextHand,
  onAction,
  onSit,
  onStand,
  onRebuy,
  onEndGame,
  onResetGame,
  onShowCards,
  onSendChat,
  onSendVoice,
  onCheckConnection,
  onShowToast,
  onLeaveRoom,
}: RoomPageProps) {
  const [shareOpen, setShareOpen] = useState(false);
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [quickChatText, setQuickChatText] = useState('');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [floatingChats, setFloatingChats] = useState<ChatMessage[]>([]);
  const [isDealingAnim, setIsDealingAnim] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [playingVoice, setPlayingVoice] = useState<PlayingVoiceInfo | null>(null);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const recTimerRef = useRef<number | null>(null);
  const recStartedAtRef = useRef<number>(0);
  const recStartingRef = useRef<boolean>(false);
  const recStoppingRef = useRef<boolean>(false);

  const prevHandRef = useRef(room.handNumber);
  const prevBoardLenRef = useRef(room.communityCards.length);
  const prevTurnRef = useRef(room.turnPlayerId);
  const prevPhaseRef = useRef(room.phase);
  const prevChatCountRef = useRef(room.chatMessages?.length ?? 0);
  const seenChatIdsRef = useRef<Set<string>>(
    new Set((room.chatMessages ?? []).map((m) => m.id))
  );

  // Tick timer every 300ms when countdowns are active
  useEffect(() => {
    if (!room.turnDeadline && !room.autoNextHandAt) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 300);
    return () => window.clearInterval(id);
  }, [room.turnDeadline, room.autoNextHandAt]);

  // Subtle sound effects & start-of-hand dealing animation
  useEffect(() => {
    let dealTimer: number | undefined;
    if (room.handNumber > prevHandRef.current && room.phase === 'playing') {
      setIsDealingAnim(true);
      soundEngine.playDeal();
      dealTimer = window.setTimeout(() => setIsDealingAnim(false), 1050);
    } else if (room.communityCards.length > prevBoardLenRef.current) {
      soundEngine.playDeal();
    }
    if (room.turnPlayerId === room.selfId && prevTurnRef.current !== room.selfId) {
      soundEngine.playTurn();
    }
    if (room.phase === 'hand_result' && prevPhaseRef.current !== 'hand_result') {
      soundEngine.playWin();
    }
    prevHandRef.current = room.handNumber;
    prevBoardLenRef.current = room.communityCards.length;
    prevTurnRef.current = room.turnPlayerId;
    prevPhaseRef.current = room.phase;
    return () => {
      if (dealTimer) window.clearTimeout(dealTimer);
    };
  }, [room.handNumber, room.communityCards.length, room.turnPlayerId, room.selfId, room.phase]);

  // Track incoming chat messages for floating bubbles & unread counter
  useEffect(() => {
    const msgs = room.chatMessages ?? [];
    const newOnes = msgs.filter((m) => !seenChatIdsRef.current.has(m.id));
    if (newOnes.length === 0) return;

    for (const m of newOnes) {
      seenChatIdsRef.current.add(m.id);
    }

    if (!chatOpen) {
      const fromOthers = newOnes.filter((m) => m.senderId !== room.selfId).length;
      if (fromOthers > 0) {
        setUnreadChatCount((c) => c + fromOthers);
      }
      setFloatingChats((prev) => [...prev, ...newOnes].slice(-3));
      const idsToRemove = new Set(newOnes.map((m) => m.id));
      window.setTimeout(() => {
        setFloatingChats((prev) => prev.filter((item) => !idsToRemove.has(item.id)));
      }, 4500);
    }
    prevChatCountRef.current = msgs.length;
  }, [room.chatMessages, chatOpen, room.selfId]);

  useEffect(() => {
    if (chatOpen) {
      setUnreadChatCount(0);
    }
  }, [chatOpen]);

  // Subscribe to currently playing voice clip (highlights speaker avatar) & unlock mobile audio on first tap
  useEffect(() => {
    const off = voicePlayer.onPlayingChange(setPlayingVoice);
    const unlockAudio = () => voicePlayer.unlock();
    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    window.addEventListener('click', unlockAudio, { once: true, passive: true });
    return () => {
      off();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('click', unlockAudio);
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      voiceRecorder.cancel();
    };
  }, []);

  const finishVoiceRecording = async () => {
    if (recStoppingRef.current) return;
    recStoppingRef.current = true;
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    setIsRecordingVoice(false);
    setRecordingSec(0);
    const res = await voiceRecorder.stopAndGetClip();
    recStoppingRef.current = false;
    if (!res.ok) {
      if (res.error) onShowToast(res.error);
      return;
    }
    if (res.audioDataUrl && res.durationSec) {
      onSendVoice({ audioDataUrl: res.audioDataUrl, durationSec: res.durationSec });
    }
  };

  const handleCancelVoiceRecording = () => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    recStartingRef.current = false;
    recStoppingRef.current = false;
    voiceRecorder.cancel();
    setIsRecordingVoice(false);
    setRecordingSec(0);
  };

  const handleVoiceToggle = async () => {
    voicePlayer.unlock();
    if (isRecordingVoice || voiceRecorder.isRecording) {
      await finishVoiceRecording();
      return;
    }
    if (recStartingRef.current || recStoppingRef.current) return;
    recStartingRef.current = true;
    const startRes = await voiceRecorder.start();
    recStartingRef.current = false;
    if (!startRes.ok) {
      if (startRes.error) onShowToast(startRes.error);
      return;
    }
    recStartedAtRef.current = Date.now();
    setIsRecordingVoice(true);
    setRecordingSec(0);
    recTimerRef.current = window.setInterval(() => {
      const sec = (Date.now() - recStartedAtRef.current) / 1000;
      setRecordingSec(sec);
      if (sec >= MAX_VOICE_SECONDS) {
        void finishVoiceRecording();
      }
    }, 100);
  };

  const selfPlayer = useMemo(
    () => room.players.find((p) => p.id === room.selfId) ?? null,
    [room.players, room.selfId]
  );

  const seatedPlayers = useMemo(
    () =>
      room.players
        .filter((p) => p.seatIndex !== null)
        .sort((a, b) => a.seatIndex! - b.seatIndex!),
    [room.players]
  );

  const spectators = useMemo(
    () => room.players.filter((p) => p.seatIndex === null),
    [room.players]
  );

  const bustedCount = useMemo(
    () => room.players.filter((p) => p.status === 'busted').length,
    [room.players]
  );

  const selfIsSeated = selfPlayer !== null && selfPlayer.seatIndex !== null;

  // Order opponents clockwise starting after self
  const tablePositionedPlayers = useMemo(() => {
    if (selfIsSeated && selfPlayer) {
      const selfIdx = seatedPlayers.findIndex((p) => p.id === selfPlayer.id);
      const clockwiseOthers: PlayerView[] = [];
      for (let offset = 1; offset < seatedPlayers.length; offset++) {
        clockwiseOthers.push(seatedPlayers[(selfIdx + offset) % seatedPlayers.length]);
      }
      const coords = OPPONENT_LAYOUTS[clockwiseOthers.length] ?? [];
      return clockwiseOthers.map((player, idx) => ({
        player,
        pos: coords[idx] ?? { x: 50, y: 12 },
      }));
    }

    const coords = SPECTATOR_FULL_LAYOUTS[seatedPlayers.length] ?? [];
    return seatedPlayers.map((player, idx) => ({
      player,
      pos: coords[idx] ?? { x: 50, y: 12 },
    }));
  }, [selfIsSeated, selfPlayer, seatedPlayers]);

  const winningBestFive = useMemo(() => {
    if (!room.lastHandResult) return undefined;
    const allCards: Card[] = [];
    for (const p of room.lastHandResult.payouts) {
      if (p.bestFive) allCards.push(...p.bestFive);
    }
    return allCards.length > 0 ? allCards : undefined;
  }, [room.lastHandResult]);

  const turnCountdownSec = room.turnDeadline
    ? Math.max(0, Math.ceil((room.turnDeadline - nowMs) / 1000))
    : null;

  const autoNextSec = room.autoNextHandAt
    ? Math.max(0, Math.ceil((room.autoNextHandAt - nowMs) / 1000))
    : null;

  const turnPlayer = room.players.find((p) => p.id === room.turnPlayerId);
  const canStartGame = room.phase === 'lobby' && seatedPlayers.length >= 2;
  const hasFreeSeat = seatedPlayers.length < room.config.maxPlayers;

  const handleActionWithSound = (action: PlayerActionType, amount?: number) => {
    if (action === 'fold') soundEngine.playFold();
    else if (action === 'check') soundEngine.playCheck();
    else soundEngine.playChip();
    onAction(action, amount);
  };

  const compactSeats = tablePositionedPlayers.length >= 5;

  // Compute flying card animation vectors (px offsets from center of felt)
  const dealingTargets = useMemo(() => {
    const targets: Array<{ id: string; dx: number; dy: number }> = tablePositionedPlayers.map(
      ({ player, pos }) => ({
        id: player.id,
        dx: Math.round((pos.x - 50) * 3.1),
        dy: Math.round((pos.y - 50) * 2.6),
      })
    );
    if (selfIsSeated && selfPlayer) {
      targets.push({ id: selfPlayer.id, dx: 0, dy: 140 });
    }
    return targets;
  }, [tablePositionedPlayers, selfIsSeated, selfPlayer]);

  const handleQuickChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickChatText.trim();
    if (!clean) return;
    onSendChat(clean);
    setQuickChatText('');
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-gradient-to-b from-[#FFFBF4] via-[#FBF1E3] to-[#F3E1CA]">
      {/* Top Bar */}
      <header className="shrink-0 px-2 sm:px-5 pt-2 pb-1.5 sm:pt-2.5 sm:pb-2 flex items-center justify-between gap-1.5 sm:gap-2 z-20">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (room.phase === 'playing') {
                const msg =
                  IS_P2P_MODE && selfPlayer?.isHost
                    ? '你是当前房主，返回首页会关闭房间，确定退出吗？'
                    : '烘焙进行中，确定先返回首页吗？（稍后可通过同一链接自动重连）';
                if (!window.confirm(msg)) {
                  return;
                }
              }
              onLeaveRoom();
            }}
            className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl sm:rounded-2xl bg-white/90 text-amber-900 shadow-xs border border-amber-200/80 hover:bg-amber-50 active:scale-95 transition"
            title="返回首页"
          >
            <ArrowLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <h1 className="truncate text-xs sm:text-base font-black text-amber-950">
                {room.config.roomName}
              </h1>
              <span className="shrink-0 rounded-md sm:rounded-lg bg-amber-100 px-1 sm:px-1.5 py-0.5 text-[9px] sm:text-[10px] font-black tracking-wider text-amber-900">
                #{room.roomCode}
              </span>
            </div>
            <div className="flex items-center gap-x-1.5 sm:gap-x-2 text-[10px] sm:text-[11px] font-bold text-amber-900/65 truncate">
              <span>
                {room.handNumber > 0
                  ? `第 ${room.handNumber}${room.config.totalHands ? `/${room.config.totalHands}` : ''} 轮`
                  : `${seatedPlayers.length}/${room.config.maxPlayers}人`}
              </span>
              <span className="text-amber-700">
                底盘 {room.currentSmallBlind}/{room.currentBigBlind}
              </span>
              {room.handsUntilBlindUp !== null && room.nextSmallBlind && room.nextBigBlind && (
                <span className="hidden sm:inline rounded-full bg-amber-100 px-2 py-0.2 text-[10px] text-amber-800">
                  {room.handsUntilBlindUp === 1
                    ? `下一轮升至 ${room.nextSmallBlind}/${room.nextBigBlind}`
                    : `${room.handsUntilBlindUp}轮后升至 ${room.nextSmallBlind}/${room.nextBigBlind}`}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right Utility Buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="flex h-8 w-8 sm:h-9 sm:w-auto sm:px-3 items-center justify-center gap-1 rounded-xl sm:rounded-2xl bg-amber-600 text-xs font-extrabold text-white shadow-sm hover:bg-amber-700 active:scale-95 transition"
            title="邀请好友"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">邀请好友</span>
          </button>

          {selfPlayer?.isHost && (
            <button
              type="button"
              onClick={() => setHostModalOpen(true)}
              className="relative flex h-8 w-8 sm:h-9 sm:w-auto sm:px-3 items-center justify-center gap-1 rounded-xl sm:rounded-2xl bg-amber-400 text-xs font-black text-amber-950 shadow-sm hover:bg-amber-500 active:scale-95 transition"
              title="房主管理"
            >
              <Crown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">房主管理</span>
              {room.config.allowHostRebuy && bustedCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white shadow">
                  {bustedCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="flex items-center justify-center gap-1 h-8 px-2 sm:h-9 sm:px-3 rounded-xl sm:rounded-2xl bg-white/95 text-amber-800 text-[11px] sm:text-xs font-extrabold shadow-xs border border-amber-200 hover:bg-amber-50 active:scale-95 transition"
            title="查看迈阿密曲奇玩法"
          >
            <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">玩法</span>
          </button>

          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="hidden sm:flex relative h-9 w-9 items-center justify-center rounded-2xl bg-white/95 text-amber-800 shadow-xs border border-amber-200 hover:bg-amber-50 transition"
            title="房间聊天"
          >
            <MessageCircle className="w-4 h-4 text-amber-700" />
            {unreadChatCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white shadow">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setLogOpen(true)}
            className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-2xl bg-white/95 text-amber-900/70 shadow-xs border border-amber-200 hover:bg-amber-50 transition"
            title="烘焙记录"
          >
            <ScrollText className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>

          <button
            type="button"
            onClick={() => setMuted(soundEngine.toggleMute())}
            className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-2xl bg-white/95 text-amber-900/70 shadow-xs border border-amber-200 hover:bg-amber-50 transition"
            title={muted ? '开启音效' : '静音'}
          >
            {muted ? (
              <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700" />
            )}
          </button>
        </div>
      </header>

      {/* Mobile Escalating Blind Hint Pill */}
      {room.handsUntilBlindUp !== null && room.nextSmallBlind && room.nextBigBlind && (
        <div className="sm:hidden shrink-0 px-3 pb-1 flex justify-center">
          <span className="rounded-full bg-amber-100/95 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
            升盘模式 ·{' '}
            {room.handsUntilBlindUp === 1
              ? `下一轮升至 ${room.nextSmallBlind}/${room.nextBigBlind}`
              : `${room.handsUntilBlindUp} 轮后升至 ${room.nextSmallBlind}/${room.nextBigBlind}`}
          </span>
        </div>
      )}

      {/* Toast Message */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 rounded-full bg-slate-800/90 px-4 py-2 text-xs font-bold text-white shadow-lg animate-card-pop">
          {toastMessage}
        </div>
      )}

      {/* Main Bakery Table Arena */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center px-1.5 py-1 sm:px-8 sm:py-4">
        <div className="relative w-full max-w-4xl h-full max-h-[560px] flex items-center justify-center">
          {/* Warm Toasted Wood Rim + Sunlit Bakery Pastry Mat */}
          <div className="bakery-table-rim relative w-[94%] sm:w-[86%] h-[82%] sm:h-[82%] rounded-[44px] sm:rounded-[68px] p-2 sm:p-3.5">
            <div className="bakery-table-surface relative w-full h-full rounded-[38px] sm:rounded-[58px] flex flex-col items-center justify-center px-2 sm:px-4">
              {/* Subtle inner pastry mat stitching */}
              <div className="pointer-events-none absolute inset-2 sm:inset-3.5 rounded-[32px] sm:rounded-[48px] border-2 border-dashed border-amber-700/15" />

              {/* Center Area: Lobby OR Live Baking Tray & Shared Plate */}
              {room.phase === 'lobby' ? (
                <div className="relative z-10 text-center max-w-xs sm:max-w-sm">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 border border-amber-200/80 px-3 py-1 text-xs font-bold text-amber-900 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    每人 {room.config.initialChips} 块饼干 · 底盘 {room.config.smallBlind}/
                    {room.config.bigBlind}
                  </div>
                  <h2 className="text-lg sm:text-2xl font-black text-amber-950">
                    {seatedPlayers.length < 2
                      ? '等待好友入座（2人起开炉）'
                      : `已有 ${seatedPlayers.length} 位好友就绪！`}
                  </h2>
                  <p className="mt-1 text-xs text-amber-900/70 font-medium">
                    {room.config.totalHands ? `共 ${room.config.totalHands} 轮` : '不限轮数'} ·{' '}
                    {room.config.blindMode === 'escalating'
                      ? `每 ${room.config.blindIntervalHands} 轮翻倍升盘`
                      : '全程固定底盘'}
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {selfPlayer?.isHost ? (
                      <button
                        type="button"
                        disabled={!canStartGame || actionPending}
                        onClick={onStartGame}
                        className="rounded-2xl bg-amber-500 border-b-4 border-amber-700 px-6 py-2.5 text-sm sm:text-base font-black text-white shadow-lg active:border-b-0 active:translate-y-0.5 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        {canStartGame ? '开炉烘焙' : '至少需 2 人入座'}
                      </button>
                    ) : (
                      <div className="rounded-2xl bg-amber-100/90 border border-amber-200 px-4 py-2 text-xs font-bold text-amber-900">
                        等待房主点击开炉烘焙…
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      className="rounded-2xl bg-white px-4 py-2.5 text-xs sm:text-sm font-extrabold text-amber-900 border border-amber-200 shadow-sm hover:bg-amber-50 transition flex items-center gap-1"
                    >
                      <Share2 className="w-4 h-4" />
                      分享链接
                    </button>
                  </div>
                </div>
              ) : room.phase === 'paused_for_rebuy' ? (
                <div className="relative z-10 rounded-3xl bg-white/95 p-4 sm:p-5 text-center shadow-xl max-w-xs sm:max-w-sm border border-amber-200 animate-card-pop">
                  <div className="text-base font-black text-slate-800 mb-1">
                    场上仅剩 1 名有饼干的玩家
                  </div>
                  <p className="text-xs text-slate-500 mb-3">
                    {selfPlayer?.isHost
                      ? '你可以给吃光饼干的好友补充饼干后继续下一轮，或直接结束查看饼干排行。'
                      : '等待房主决定是否给好友补充饼干继续或结束本场…'}
                  </p>
                  {selfPlayer?.isHost && (
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHostModalOpen(true)}
                        className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-black text-amber-950 shadow-xs"
                      >
                        给好友加饼干
                      </button>
                      {seatedPlayers.filter((p) => p.chips > 0).length >= 2 && (
                        <button
                          type="button"
                          onClick={onNextHand}
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-black text-white shadow-xs"
                        >
                          继续下一轮
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onEndGame}
                        className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2 text-xs font-extrabold text-rose-600"
                      >
                        结束查看排行
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative z-10 flex flex-col items-center">
                  {/* Live Active Turn Spotlight Pill on Table */}
                  {room.phase === 'playing' && turnPlayer && (
                    <div
                      className={`mb-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] sm:text-xs font-black shadow-md border ${
                        turnPlayer.id === room.selfId
                          ? 'bg-amber-400 text-amber-950 border-white animate-gentle-bob'
                          : 'bg-white/95 text-slate-800 border-amber-300'
                      }`}
                    >
                      <span className="text-sm">{turnPlayer.avatar}</span>
                      <span>
                        {turnPlayer.id === room.selfId
                          ? '轮到你做决定！'
                          : `轮到 ${turnPlayer.nickname} 思考中…`}
                      </span>
                      {turnCountdownSec !== null && (
                        <span className="rounded-full bg-amber-950/15 px-1.5 py-0.2 text-[10px]">
                          {turnCountdownSec}s
                        </span>
                      )}
                    </div>
                  )}

                  {/* Shared Cookie Plate Pills */}
                  <div className="mb-2.5 flex flex-wrap items-center justify-center gap-1.5">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-900/90 px-3.5 py-1 text-xs sm:text-sm font-black text-amber-200 shadow border border-amber-700/40">
                      <Coins className="w-3.5 h-3.5 text-amber-300" />
                      <span>共享盘 {room.potTotal.toLocaleString()} 🍪</span>
                    </div>
                    {room.pots.length > 1 &&
                      room.pots.map((pot, idx) => (
                        <span
                          key={idx}
                          className="rounded-full bg-amber-900/15 border border-amber-800/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-950"
                        >
                          {idx === 0 ? '主盘' : `分盘${idx}`} {pot.amount}
                        </span>
                      ))}
                  </div>

                  {/* 5 Community Dessert Flavor Cards */}
                  <div className="flex items-center justify-center gap-1 sm:gap-2">
                    {[0, 1, 2, 3, 4].map((slot) => {
                      const c = room.communityCards[slot];
                      if (!c) {
                        return (
                          <div
                            key={slot}
                            className="w-11 h-[60px] sm:w-15 sm:h-[82px] rounded-2xl border-2 border-dashed border-amber-800/20 bg-amber-900/5"
                          />
                        );
                      }
                      return (
                        <PlayingCard
                          key={`${c.rank}-${c.suit}`}
                          card={c}
                          size="md"
                          highlighted={
                            room.phase === 'hand_result' && cardInList(c, winningBestFive)
                          }
                        />
                      );
                    })}
                  </div>

                  {/* Hand Result Banner */}
                  {room.phase === 'hand_result' && room.lastHandResult && (
                    <div className="mt-3 flex flex-col items-center gap-1.5 animate-card-pop">
                      <div className="rounded-2xl bg-white/95 px-4 py-1.5 text-center shadow-lg border border-amber-300">
                        <div className="text-xs sm:text-sm font-black text-slate-800">
                          {room.lastHandResult.payouts.map((p, idx) => (
                            <span key={idx} className={idx > 0 ? 'ml-2' : ''}>
                              🏆 {p.winnerNames.join('、')} 赢 {p.amount}
                              {p.handLabelZh ? `（${p.handLabelZh}）` : ''}
                            </span>
                          ))}
                        </div>
                        {room.lastHandResult.bustedPlayerNames.length > 0 && (
                          <div className="text-[11px] font-bold text-rose-500 mt-0.5">
                            {room.lastHandResult.bustedPlayerNames.join('、')} 饼干吃光，转入旁观席
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {autoNextSec !== null && autoNextSec <= 3 ? (
                          <span className="rounded-full bg-gradient-to-r from-amber-400 to-orange-400 px-3.5 py-1 text-xs font-black text-amber-950 shadow-md border border-white animate-pulse">
                            ✨ 即将开启下一轮烘焙… ({autoNextSec}s)
                          </span>
                        ) : autoNextSec !== null ? (
                          <span className="rounded-full bg-amber-900/80 px-3 py-1 text-[11px] font-bold text-amber-100">
                            开盖展示中 · {autoNextSec}s 后开始下一轮
                          </span>
                        ) : null}
                        {selfPlayer?.isHost && (
                          <button
                            type="button"
                            onClick={onNextHand}
                            className="rounded-full bg-amber-400 px-3 py-1 text-[11px] font-black text-amber-950 shadow hover:bg-amber-300 transition flex items-center gap-1"
                          >
                            <SkipForward className="w-3 h-3" />
                            立刻下一轮
                          </button>
                        )}
                        {room.canShowCards && (
                          <button
                            type="button"
                            onClick={onShowCards}
                            className="rounded-full bg-white px-3 py-1 text-[11px] font-extrabold text-amber-900 border border-amber-200 shadow hover:bg-amber-50 transition"
                          >
                            晒出私藏卡
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Start-of-Hand Card Dealing Animation Overlay */}
          {isDealingAnim && dealingTargets.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
              <div className="relative">
                {/* Center deck indicator */}
                <div className="flex flex-col items-center">
                  <div className="relative">
                    <PlayingCard faceDown size="sm" />
                  </div>
                  <span className="mt-1.5 rounded-full bg-amber-400/95 px-2.5 py-0.5 text-[11px] font-black text-amber-950 shadow">
                    第 {room.handNumber} 轮分发风味卡中…
                  </span>
                </div>

                {/* Flying cards to every seated player (2 cards per player, staggered dynamically) */}
                {[0, 1].map((round) =>
                  dealingTargets.map((target, idx) => {
                    const staggerMs = Math.min(
                      65,
                      Math.floor(620 / Math.max(1, dealingTargets.length * 2))
                    );
                    const delayMs = (round * dealingTargets.length + idx) * staggerMs;
                    const style = {
                      '--dx': `${target.dx}px`,
                      '--dy': `${target.dy}px`,
                      animationDelay: `${delayMs}ms`,
                    } as CSSProperties;
                    return (
                      <div
                        key={`${round}-${target.id}`}
                        style={style}
                        className="animate-deal-fly absolute left-1/2 top-1/2"
                      >
                        <PlayingCard faceDown size="xs" />
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Floating Incoming Chat & Voice Bubbles */}
          {floatingChats.length > 0 && !chatOpen && (
            <div className="pointer-events-none absolute bottom-1 left-1 sm:left-3 z-30 flex flex-col gap-1 max-w-[75%] sm:max-w-xs">
              {floatingChats.map((msg) => (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => {
                    if (msg.audioDurationSec && voicePlayer.hasClip(msg.id)) {
                      voicePlayer.replayClip(msg.id);
                    } else {
                      setChatOpen(true);
                    }
                  }}
                  className="pointer-events-auto text-left inline-flex items-center gap-1.5 rounded-2xl bg-amber-950/80 backdrop-blur-xs px-3 py-1.5 text-xs text-white shadow-md animate-card-pop"
                >
                  <span className="shrink-0">{msg.senderAvatar}</span>
                  <span className="font-bold text-amber-300 shrink-0">{msg.senderName}:</span>
                  {msg.audioDurationSec ? (
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-300">
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{msg.text}</span>
                    </span>
                  ) : (
                    <span className="truncate">{msg.text}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Positioned Seats Overlay */}
          {tablePositionedPlayers.map(({ player, pos }) => (
            <div
              key={player.id}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
            >
              <SeatNode
                player={player}
                isSelf={player.id === room.selfId}
                isWinner={room.lastHandResult?.winnerIds.includes(player.id) ?? false}
                isSpeaking={playingVoice?.senderId === player.id}
                winningBestFive={winningBestFive}
                turnCountdownSec={player.isTurn ? turnCountdownSec : null}
                compact={compactSeats}
              />
            </div>
          ))}
        </div>
      </main>

      {/* Spectator Strip (if any spectators/busted players exist) */}
      {spectators.length > 0 && (
        <div className="shrink-0 px-3 pb-1 flex items-center justify-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900/60">
            <Eye className="w-3.5 h-3.5" />
            旁观：
          </span>
          {spectators.map((s) => (
            <span
              key={s.id}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                s.status === 'busted'
                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                  : 'bg-white/80 text-slate-600 border-slate-200'
              }`}
            >
              <span>{s.avatar}</span>
              <span>{s.nickname}</span>
              {s.status === 'busted' && <span className="text-[10px]">(饼干吃光)</span>}
              {s.pendingRebuyAmount > 0 && (
                <span className="text-[10px] text-amber-600">下局+{s.pendingRebuyAmount}🍪</span>
              )}
              {selfPlayer?.isHost && room.config.allowHostRebuy && s.status === 'busted' && (
                <button
                  type="button"
                  onClick={() => setHostModalOpen(true)}
                  className="ml-0.5 rounded-full bg-amber-400 px-1.5 py-0.2 text-[10px] font-black text-amber-950"
                >
                  加饼干
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Bottom Self HUD & Action Area */}
      <footer className="shrink-0 bg-white/90 backdrop-blur-md border-t border-emerald-100/90 px-2.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-3 sm:pt-2.5 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.06)] z-30">
        {selfIsSeated && selfPlayer ? (
          <div className="max-w-3xl mx-auto">
            {/* Self Row: Hole Cards + Self Info Pill */}
            <div className="flex items-center justify-between gap-2 sm:gap-3 mb-1.5 sm:mb-2">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                {/* Large Self Hole Cards */}
                <div className="flex -space-x-1.5 sm:-space-x-2 shrink-0">
                  {selfPlayer.holeCards && selfPlayer.holeCards.length > 0 ? (
                    selfPlayer.holeCards.map((c, idx) => (
                      <PlayingCard
                        key={idx}
                        card={c}
                        size="lg"
                        highlighted={
                          room.phase === 'hand_result' &&
                          (room.lastHandResult?.winnerIds.includes(selfPlayer.id) ?? false) &&
                          cardInList(c, winningBestFive)
                        }
                        dimmed={selfPlayer.status === 'folded'}
                      />
                    ))
                  ) : (
                    <div className="flex items-center gap-1.5 rounded-2xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800 border border-amber-200">
                      <span className="text-xl">{selfPlayer.avatar}</span>
                      <span>等待开炉</span>
                    </div>
                  )}
                </div>

                {/* Self Avatar with Turn Spotlight + Chips & Badges */}
                <div className="relative shrink-0">
                  {selfPlayer.isTurn && (
                    <span className="pointer-events-none absolute -inset-1 rounded-full bg-amber-400/55 animate-ping" />
                  )}
                  <div
                    className={`relative flex h-8 w-8 sm:h-10 sm:w-10 items-center justify-center rounded-full text-lg sm:text-xl transition-transform ${
                      selfPlayer.isTurn
                        ? 'bg-gradient-to-br from-amber-200 to-orange-200 ring-2 ring-amber-500 scale-105 shadow-md'
                        : 'bg-emerald-50 border border-emerald-200'
                    }`}
                  >
                    <span>{selfPlayer.avatar}</span>
                    {selfPlayer.isTurn && (
                      <span className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 sm:h-4 sm:w-4 items-center justify-center rounded-full bg-orange-500 text-[8px] sm:text-[9px] text-white shadow ring-1 sm:ring-2 ring-white">
                        ⚡
                      </span>
                    )}
                  </div>
                </div>

                {/* Self Chips & Badges */}
                <div className="min-w-0">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="truncate text-xs sm:text-sm font-black text-slate-800 max-w-[90px] sm:max-w-none">
                      {selfPlayer.nickname}
                    </span>
                    {selfPlayer.isDealer && (
                      <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-black text-amber-950">
                        👨‍🍳 主厨
                      </span>
                    )}
                    {selfPlayer.isSmallBlind && (
                      <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-white">
                        小垫
                      </span>
                    )}
                    {selfPlayer.isBigBlind && (
                      <span className="rounded-full bg-violet-500 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-white">
                        大垫
                      </span>
                    )}
                    {selfPlayer.status === 'all_in' && (
                      <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-white">
                        全端上!
                      </span>
                    )}
                    {selfPlayer.status === 'folded' && (
                      <span className="rounded-full bg-stone-200 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-bold text-stone-600">
                        不要了
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs font-black text-emerald-700 flex-wrap">
                    <span>🍪 {selfPlayer.chips.toLocaleString()}</span>
                    {selfPlayer.currentBet > 0 && (
                      <span className="text-amber-600">已放 {selfPlayer.currentBet}</span>
                    )}
                    {selfPlayer.evaluatedHand && (
                      <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] sm:text-[11px] text-amber-900">
                        {selfPlayer.evaluatedHand.labelZh}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Right status indicator (lobby stand button always visible; playing pills desktop-only since center felt shows turn on mobile) */}
              <div className="shrink-0 text-right">
                {room.phase === 'lobby' && (
                  <button
                    type="button"
                    onClick={onStand}
                    className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
                  >
                    切换旁观
                  </button>
                )}
                {room.phase === 'playing' && room.turnPlayerId === room.selfId && (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 text-xs font-black text-amber-950 animate-pulse">
                    轮到你行动
                    {turnCountdownSec !== null ? ` · ${turnCountdownSec}s` : ''}
                  </span>
                )}
                {room.phase === 'playing' && room.turnPlayerId !== room.selfId && (
                  <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-900/70">
                    {turnPlayer ? `等待 ${turnPlayer.nickname}…` : '自动出炉中…'}
                  </span>
                )}
              </div>
            </div>

            {/* Action Buttons when it's your turn */}
            {room.myActions && (
              <ActionBar
                options={room.myActions}
                potTotal={room.potTotal}
                currentBetToMatch={room.currentBetToMatch}
                myCurrentBet={selfPlayer.currentBet}
                bigBlind={room.currentBigBlind}
                disabled={actionPending}
                onAction={handleActionWithSound}
              />
            )}
          </div>
        ) : (
          /* Spectator / Busted Footer */
          <div className="max-w-xl mx-auto flex items-center justify-between gap-3 py-1">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
                <Eye className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black text-slate-700">
                  {selfPlayer?.status === 'busted'
                    ? '饼干已吃光 · 自动旁观中'
                    : '旁观模式'}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {selfPlayer?.status === 'busted'
                    ? selfPlayer.pendingRebuyAmount > 0
                      ? `房主已为你补充 ${selfPlayer.pendingRebuyAmount} 块饼干，将在下一轮自动回归！`
                      : room.config.allowHostRebuy
                        ? '本房间支持补充饼干，可请房主在「房主管理」中为你加饼干回归'
                        : '可继续观看好友精彩烘焙直至结束'
                    : selfPlayer?.pendingJoinSeat !== null
                      ? '已预约空位，将在下一轮自动领取饼干上桌！'
                      : '当前正在旁观，有空位时可随时申请入座'}
                </div>
              </div>
            </div>

            {selfPlayer &&
              selfPlayer.status !== 'busted' &&
              selfPlayer.pendingJoinSeat === null &&
              hasFreeSeat &&
              room.phase !== 'finished' && (
                <button
                  type="button"
                  onClick={onSit}
                  className="shrink-0 rounded-2xl bg-amber-500 border-b-4 border-amber-700 px-4 py-2 text-xs sm:text-sm font-black text-white shadow active:border-b-0 active:translate-y-0.5 transition flex items-center gap-1"
                >
                  <UserPlus className="w-4 h-4" />
                  {room.phase === 'lobby' ? '入座烘焙桌' : '下一轮入座'}
                </button>
              )}
          </div>
        )}

        {/* Live Recording Status Pill (Tap to Send or Cancel) */}
        {isRecordingVoice && (
          <div className="max-w-3xl mx-auto mb-1.5 flex items-center justify-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-rose-500 px-3 py-1 text-xs font-black text-white shadow-md">
              <span className="h-2 w-2 rounded-full bg-white animate-ping" />
              <span>
                录音中 {recordingSec.toFixed(1)}s / {MAX_VOICE_SECONDS}s
              </span>
            </div>
            <button
              type="button"
              onClick={() => void finishVoiceRecording()}
              className="rounded-full bg-amber-600 px-3 py-1 text-xs font-black text-white shadow-xs hover:bg-amber-700 active:scale-95 transition"
            >
              发送
            </button>
            <button
              type="button"
              onClick={handleCancelVoiceRecording}
              className="inline-flex items-center gap-0.5 rounded-full bg-stone-200 px-2.5 py-1 text-xs font-bold text-stone-700 hover:bg-stone-300 active:scale-95 transition"
            >
              <X className="w-3 h-3" />
              取消
            </button>
          </div>
        )}

        {/* Always-Ready In-Room Text + Tap-to-Talk Voice Bar */}
        <form
          onSubmit={handleQuickChatSubmit}
          className="max-w-3xl mx-auto mt-1.5 pt-1.5 border-t border-amber-100 flex items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="relative flex h-8 px-2 sm:px-2.5 shrink-0 items-center gap-1 rounded-xl bg-amber-50 text-amber-900 text-xs font-extrabold hover:bg-amber-100 transition"
            title="查看全部聊天与语音记录"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">记录</span>
            {unreadChatCount > 0 && (
              <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white">
                {unreadChatCount > 9 ? '9+' : unreadChatCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleVoiceToggle()}
            className={`flex h-8 px-2.5 shrink-0 items-center gap-1 rounded-xl text-xs font-extrabold select-none transition ${
              isRecordingVoice
                ? 'bg-rose-500 text-white shadow-inner hover:bg-rose-600'
                : 'bg-amber-100 text-amber-900 hover:bg-amber-200 active:scale-95'
            }`}
            title="点击开始录音，再点一次发送（最长 8 秒）"
          >
            {isRecordingVoice ? (
              <Square className="w-3 h-3 fill-current" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
            <span>{isRecordingVoice ? '点此发送' : '语音'}</span>
          </button>

          <input
            type="text"
            maxLength={120}
            value={quickChatText}
            onChange={(e) => setQuickChatText(e.target.value)}
            placeholder="发消息给好友…"
            className="flex-1 min-w-0 h-8 rounded-xl border border-amber-200/90 bg-amber-50/40 px-2.5 text-xs font-medium text-amber-950 placeholder:text-amber-900/40 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <button
            type="submit"
            disabled={!quickChatText.trim()}
            className="flex h-8 px-2.5 sm:px-3 shrink-0 items-center gap-1 rounded-xl bg-amber-700 text-xs font-extrabold text-white shadow-2xs hover:bg-amber-800 active:scale-95 transition disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">发送</span>
          </button>
        </form>
      </footer>

      {/* Modals & Drawers */}
      {shareOpen && (
        <ShareModal
          roomCode={room.roomCode}
          roomName={room.config.roomName}
          onClose={() => setShareOpen(false)}
        />
      )}

      {hostModalOpen && selfPlayer?.isHost && (
        <HostControlModal
          room={room}
          onRebuy={onRebuy}
          onEndGame={onEndGame}
          onResetGame={onResetGame}
          onClose={() => setHostModalOpen(false)}
        />
      )}

      {logOpen && <TableLogDrawer room={room} onClose={() => setLogOpen(false)} />}

      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}

      {chatOpen && (
        <ChatPanel
          messages={room.chatMessages ?? []}
          selfId={room.selfId}
          playingVoice={playingVoice}
          onSend={onSendChat}
          onClose={() => setChatOpen(false)}
        />
      )}

      {room.phase === 'finished' && room.settlement && (
        <SettlementModal
          roomName={room.config.roomName}
          handsPlayed={room.handNumber}
          entries={room.settlement}
          isHost={selfPlayer?.isHost ?? false}
          onPlayAgain={onResetGame}
          onBackHome={onLeaveRoom}
        />
      )}

      {/* Host Offline / Room Closed Overlay */}
      {hostStatus.offline && !selfPlayer?.isHost && room.phase !== 'finished' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl border-2 border-rose-200 animate-card-pop">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-500">
              <WifiOff className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-black text-slate-800">
              {hostStatus.closed ? '房主已关闭房间' : '暂未收到房主响应'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
              {hostStatus.reason || '网络波动或房主切到后台时可能短暂失联。'}
            </p>
            {!hostStatus.closed && (
              <p className="mt-2 text-[11px] font-bold text-amber-700">
                如果房主仍在桌前，点击下方按钮即可重新握手恢复…
              </p>
            )}
            <div className="mt-5 flex flex-col gap-2">
              {!hostStatus.closed && (
                <button
                  type="button"
                  onClick={onCheckConnection}
                  className="w-full rounded-2xl bg-amber-600 border-b-4 border-amber-800 py-3 text-sm font-black text-white shadow-md active:border-b-0 active:translate-y-0.5 transition flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-4 h-4" />
                  重新检测连接
                </button>
              )}
              <button
                type="button"
                onClick={onLeaveRoom}
                className={`w-full rounded-2xl py-3 text-sm font-black transition ${
                  hostStatus.closed
                    ? 'bg-amber-600 border-b-4 border-amber-800 text-white shadow-md active:border-b-0 active:translate-y-0.5'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                }`}
              >
                返回首页
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
