import { useEffect, useState } from 'react';
import {
  AVATAR_PRESETS,
  DEFAULT_ROOM_CONFIG,
  type BlindMode,
  type RoomConfig,
} from '@shared/types';
import {
  BookOpen,
  Clock,
  Coins,
  PlusCircle,
  RefreshCw,
  Repeat,
  Sparkles,
  TrendingUp,
  Users,
  LogIn,
} from 'lucide-react';
import { RulesModal } from '../components/RulesModal';
import { IS_P2P_MODE } from '../transport';
import { loadProfile, saveProfile } from '../utils/session';

interface RoomPreview {
  exists: boolean;
  roomCode?: string;
  roomName?: string;
  playerCount?: number;
  seatedCount?: number;
  maxPlayers?: number;
  phase?: string;
}

interface HomePageProps {
  initialJoinCode?: string | null;
  connecting: boolean;
  errorMessage: string | null;
  onCreateRoom: (nickname: string, avatar: string, config: RoomConfig) => void;
  onJoinRoom: (roomCode: string, nickname: string, avatar: string) => void;
}

export function HomePage({
  initialJoinCode,
  connecting,
  errorMessage,
  onCreateRoom,
  onJoinRoom,
}: HomePageProps) {
  const saved = loadProfile();
  const [nickname, setNickname] = useState(saved.nickname);
  const [avatar, setAvatar] = useState(saved.avatar || AVATAR_PRESETS[0]);
  const [activeTab, setActiveTab] = useState<'create' | 'join'>(
    initialJoinCode ? 'join' : 'create'
  );
  const [joinCode, setJoinCode] = useState(initialJoinCode?.toUpperCase() ?? '');
  const [preview, setPreview] = useState<RoomPreview | null>(null);

  // Room config state
  const [roomName, setRoomName] = useState(DEFAULT_ROOM_CONFIG.roomName);
  const [maxPlayers, setMaxPlayers] = useState(DEFAULT_ROOM_CONFIG.maxPlayers);
  const [initialChips, setInitialChips] = useState(DEFAULT_ROOM_CONFIG.initialChips);
  const [smallBlind, setSmallBlind] = useState(DEFAULT_ROOM_CONFIG.smallBlind);
  const [bigBlind, setBigBlind] = useState(DEFAULT_ROOM_CONFIG.bigBlind);
  const [blindMode, setBlindMode] = useState<BlindMode>(DEFAULT_ROOM_CONFIG.blindMode);
  const [blindIntervalHands, setBlindIntervalHands] = useState(
    DEFAULT_ROOM_CONFIG.blindIntervalHands
  );
  const [unlimitedHands, setUnlimitedHands] = useState(false);
  const [totalHands, setTotalHands] = useState(DEFAULT_ROOM_CONFIG.totalHands ?? 20);
  const [allowHostRebuy, setAllowHostRebuy] = useState(DEFAULT_ROOM_CONFIG.allowHostRebuy);
  const [turnTimeoutSec, setTurnTimeoutSec] = useState(DEFAULT_ROOM_CONFIG.turnTimeoutSec);
  const [localError, setLocalError] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setActiveTab('join');
      setJoinCode(initialJoinCode.toUpperCase());
    }
  }, [initialJoinCode]);

  // Fetch room preview when user has a 6-char room code (only in server mode)
  useEffect(() => {
    const code = joinCode.trim().toUpperCase();
    if (IS_P2P_MODE || activeTab !== 'join' || code.length < 4) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/rooms/${encodeURIComponent(code)}`)
      .then((r) => r.json())
      .then((data: RoomPreview) => {
        if (!cancelled) setPreview(data);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [joinCode, activeTab]);

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim();
    if (!cleanName) {
      setLocalError('请先输入你的昵称');
      return;
    }
    if (bigBlind < smallBlind) {
      setLocalError('大垫饼干数不能小于小垫饼干数');
      return;
    }
    if (initialChips < bigBlind * 2) {
      setLocalError(`每人初始饼干至少需要达到大垫的 2 倍（${bigBlind * 2} 块）`);
      return;
    }
    setLocalError(null);
    saveProfile({ nickname: cleanName, avatar });

    const config: RoomConfig = {
      roomName: roomName.trim() || '一起吃饼干',
      maxPlayers,
      initialChips,
      smallBlind,
      bigBlind,
      blindMode,
      blindIntervalHands: Math.max(1, blindIntervalHands),
      totalHands: unlimitedHands ? null : Math.max(1, totalHands),
      allowHostRebuy,
      turnTimeoutSec,
    };
    onCreateRoom(cleanName, avatar, config);
  };

  const handleSubmitJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim();
    const cleanCode = joinCode.trim().toUpperCase();
    if (!cleanName) {
      setLocalError('请先输入你的昵称');
      return;
    }
    if (!cleanCode) {
      setLocalError('请输入 6 位房间号');
      return;
    }
    setLocalError(null);
    saveProfile({ nickname: cleanName, avatar });
    onJoinRoom(cleanCode, cleanName, avatar);
  };

  const displayError = localError || errorMessage;

  return (
    <div className="min-h-full bg-gradient-to-b from-[#FFFBF4] via-[#FDF3E6] to-[#F6E4CE] px-4 py-6 sm:py-10 flex flex-col items-center">
      <div className="w-full max-w-lg">
        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="flex items-center justify-center gap-2.5">
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-amber-950">
              一起<span className="text-amber-600">吃饼干</span> 🍪
            </h1>
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-white/95 px-3 py-1.5 text-xs font-extrabold text-amber-800 shadow-sm border border-amber-200 hover:bg-amber-50 active:scale-95 transition"
            >
              <BookOpen className="w-3.5 h-3.5" />
              玩法
            </button>
          </div>
          <p className="mt-1.5 text-sm text-amber-900/65">
            开好友房分享链接，迈阿密曲奇风味卡派对
          </p>
        </div>

        {/* Invite Banner when arriving via /room/CODE */}
        {initialJoinCode && (
          <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900 shadow-xs">
            <div className="font-black flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-500" />
              好友邀请你加入房间 #{initialJoinCode.toUpperCase()}
            </div>
            {IS_P2P_MODE ? (
              <div className="mt-1 text-xs text-amber-800">
                输入昵称后点击下方按钮，即可直连房主烘焙桌开玩！
              </div>
            ) : preview?.exists ? (
              <div className="mt-1 text-xs text-amber-800">
                「{preview.roomName}」· 当前 {preview.seatedCount}/{preview.maxPlayers} 人在桌
                {preview.phase === 'lobby' ? '（等待开局）' : '（对局进行中，进入后可观战/预约入座）'}
              </div>
            ) : preview && !preview.exists ? (
              <div className="mt-1 text-xs text-rose-600 font-semibold">
                未找到该房间，可能已关闭或链接有误。
              </div>
            ) : null}
          </div>
        )}

        {/* Main Card */}
        <div className="rounded-3xl bg-[#FFFDF9]/95 backdrop-blur-md p-5 sm:p-6 shadow-[0_14px_40px_-14px_rgba(146,84,32,0.22)] border border-amber-200/80">
          {/* Profile Picker */}
          <div className="mb-5">
            <label className="block text-xs font-extrabold text-slate-500 mb-2">
              选择头像与昵称
            </label>
            <div className="flex gap-2 overflow-x-auto py-2 px-1.5 -mx-1.5 mb-2">
              {AVATAR_PRESETS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setAvatar(item)}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-xl transition ${
                    avatar === item
                      ? 'bg-amber-100 ring-2 ring-amber-600 scale-105 shadow-xs'
                      : 'bg-amber-50/50 hover:bg-amber-100/70'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-2xl border border-amber-200">
                {avatar}
              </div>
              <input
                type="text"
                maxLength={16}
                placeholder="输入你的昵称（如：曲奇小王）"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="flex-1 rounded-2xl border border-amber-200/90 bg-amber-50/40 px-4 py-2.5 text-sm font-bold text-amber-950 placeholder:text-amber-900/35 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-amber-100/70 p-1.5 mb-5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('create');
                setLocalError(null);
              }}
              className={`rounded-xl py-2.5 text-sm font-black transition flex items-center justify-center gap-1.5 ${
                activeTab === 'create'
                  ? 'bg-white text-amber-900 shadow-sm'
                  : 'text-amber-900/60 hover:text-amber-900'
              }`}
            >
              <PlusCircle className="w-4 h-4" />
              创建好友房
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('join');
                setLocalError(null);
              }}
              className={`rounded-xl py-2.5 text-sm font-black transition flex items-center justify-center gap-1.5 ${
                activeTab === 'join'
                  ? 'bg-white text-amber-900 shadow-sm'
                  : 'text-amber-900/60 hover:text-amber-900'
              }`}
            >
              <LogIn className="w-4 h-4" />
              加入房间
            </button>
          </div>

          {displayError && (
            <div className="mb-4 rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-600">
              {displayError}
            </div>
          )}

          {activeTab === 'create' ? (
            <form onSubmit={handleSubmitCreate} className="space-y-4">
              {/* Room Name + Max Players */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-500 mb-1">房间名称</label>
                  <input
                    type="text"
                    maxLength={24}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-sm font-bold text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-900/70 mb-1 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-amber-700" />
                    人数上限
                  </label>
                  <select
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
                    className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-sm font-bold text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {[9, 8, 7, 6, 5, 4, 3, 2].map((n) => (
                      <option key={n} value={n}>
                        {n} 人桌
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Initial Chips */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-500 flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5 text-amber-500" />
                    每人拥有初始饼干
                  </label>
                  <div className="flex gap-1">
                    {[520, 1000, 2000, 5000].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setInitialChips(v)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                          initialChips === v
                            ? 'bg-amber-700 text-white'
                            : 'bg-amber-100/70 text-amber-900 hover:bg-amber-200/80'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  min={20}
                  step={50}
                  value={initialChips}
                  onChange={(e) => setInitialChips(Math.max(0, Math.floor(Number(e.target.value))))}
                  className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-sm font-black text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Small Blind / Big Blind -> 小垫 / 大垫 */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-amber-900/70">起步底盘（小垫 / 大垫）</label>
                  <div className="flex gap-1">
                    {[
                      [5, 10],
                      [10, 20],
                      [25, 50],
                      [50, 100],
                    ].map(([sb, bb]) => (
                      <button
                        key={`${sb}/${bb}`}
                        type="button"
                        onClick={() => {
                          setSmallBlind(sb);
                          setBigBlind(bb);
                        }}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                          smallBlind === sb && bigBlind === bb
                            ? 'bg-amber-700 text-white'
                            : 'bg-amber-100/70 text-amber-900 hover:bg-amber-200/80'
                        }`}
                      >
                        {sb}/{bb}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-900/45">
                      小垫
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={smallBlind}
                      onChange={(e) => {
                        const v = Math.max(1, Math.floor(Number(e.target.value)));
                        setSmallBlind(v);
                        if (bigBlind < v) setBigBlind(v * 2);
                      }}
                      className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 pl-12 pr-3 py-2 text-right text-sm font-black text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-900/45">
                      大垫
                    </span>
                    <input
                      type="number"
                      min={1}
                      value={bigBlind}
                      onChange={(e) => setBigBlind(Math.max(1, Math.floor(Number(e.target.value))))}
                      className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 pl-12 pr-3 py-2 text-right text-sm font-black text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              </div>

              {/* Blind Mode: Fixed vs Escalating every N hands */}
              <div className="rounded-2xl bg-amber-50/60 border border-amber-200/70 p-3">
                <label className="block text-xs font-bold text-amber-900/80 mb-2 flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-amber-700" />
                  底盘变化模式
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBlindMode('fixed')}
                    className={`rounded-xl py-2 px-3 text-xs font-extrabold border transition ${
                      blindMode === 'fixed'
                        ? 'bg-amber-700 text-white border-amber-800 shadow-xs'
                        : 'bg-white text-amber-900/75 border-amber-200 hover:border-amber-400'
                    }`}
                  >
                    全程固定底盘
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlindMode('escalating')}
                    className={`rounded-xl py-2 px-3 text-xs font-extrabold border transition ${
                      blindMode === 'escalating'
                        ? 'bg-amber-700 text-white border-amber-800 shadow-xs'
                        : 'bg-white text-amber-900/75 border-amber-200 hover:border-amber-400'
                    }`}
                  >
                    每 N 轮翻倍升盘
                  </button>
                </div>

                {blindMode === 'escalating' && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                    <span className="text-xs font-bold text-slate-500">升盘间隔</span>
                    <div className="flex items-center gap-1.5">
                      {[5, 10, 15].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setBlindIntervalHands(n)}
                          className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                            blindIntervalHands === n
                              ? 'bg-amber-400 text-amber-950'
                              : 'bg-white text-slate-600 border border-slate-200'
                          }`}
                        >
                          每{n}轮
                        </button>
                      ))}
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={blindIntervalHands}
                        onChange={(e) =>
                          setBlindIntervalHands(Math.max(1, Math.floor(Number(e.target.value))))
                        }
                        className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-black text-slate-800"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Total Hands */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-amber-900/70 flex items-center gap-1">
                    <Repeat className="w-3.5 h-3.5 text-amber-700" />
                    房间游戏轮数
                  </label>
                  <div className="flex gap-1">
                    {[10, 20, 30, 50].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setUnlimitedHands(false);
                          setTotalHands(n);
                        }}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                          !unlimitedHands && totalHands === n
                            ? 'bg-amber-700 text-white'
                            : 'bg-amber-100/70 text-amber-900 hover:bg-amber-200/80'
                        }`}
                      >
                        {n}轮
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setUnlimitedHands(true)}
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                        unlimitedHands
                          ? 'bg-amber-700 text-white'
                          : 'bg-amber-100/70 text-amber-900 hover:bg-amber-200/80'
                      }`}
                    >
                      不限
                    </button>
                  </div>
                </div>
                {!unlimitedHands ? (
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={totalHands}
                    onChange={(e) => setTotalHands(Math.max(1, Math.floor(Number(e.target.value))))}
                    className="w-full rounded-xl border border-amber-200/80 bg-amber-50/40 px-3 py-2 text-sm font-black text-amber-950 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs font-bold text-amber-900">
                    不限轮数：持续对局直到场上仅剩 1 名赢家或房主手动结束
                  </div>
                )}
              </div>

              {/* Rebuy Toggle & Turn Timeout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-start gap-2.5 rounded-2xl bg-amber-50/80 border border-amber-200/90 p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowHostRebuy}
                    onChange={(e) => setAllowHostRebuy(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-amber-700"
                  />
                  <div>
                    <div className="text-xs font-extrabold text-amber-950 flex items-center gap-1">
                      <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
                      允许房主补充饼干
                    </div>
                    <div className="text-[11px] text-amber-900/75 leading-snug mt-0.5">
                      饼干吃光默认旁观，房主可随时给其补充饼干并在下一轮回归
                    </div>
                  </div>
                </label>

                <div className="rounded-2xl bg-amber-50/50 border border-amber-200/70 p-3">
                  <label className="block text-xs font-bold text-amber-900/80 mb-1.5 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    单次行动限时
                  </label>
                  <select
                    value={turnTimeoutSec}
                    onChange={(e) => setTurnTimeoutSec(Number(e.target.value))}
                    className="w-full rounded-xl border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-bold text-amber-950 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value={0}>不限时（轻松好友局）</option>
                    <option value={30}>30 秒（超时先等等/不要了）</option>
                    <option value={45}>45 秒（超时先等等/不要了）</option>
                    <option value={60}>60 秒（超时先等等/不要了）</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={connecting}
                className="w-full rounded-2xl bg-amber-700 border-b-4 border-amber-900 py-3.5 text-base font-black text-white shadow-lg shadow-amber-900/20 hover:bg-amber-800 active:border-b-0 active:translate-y-0.5 transition disabled:opacity-50"
              >
                {connecting ? '正在创建房间…' : '创建好友房并生成分享链接'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmitJoin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-amber-900/70 mb-1.5">
                  输入 6 位房间号
                </label>
                <input
                  type="text"
                  maxLength={8}
                  placeholder="例如：AB3K9P"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  className="w-full rounded-2xl border-2 border-amber-300 bg-amber-50/50 px-4 py-3.5 text-center text-2xl font-black tracking-[0.22em] text-amber-950 placeholder:text-amber-900/30 placeholder:tracking-normal placeholder:text-base focus:bg-white focus:border-amber-600 focus:outline-none"
                />
                {preview?.exists && !initialJoinCode && (
                  <p className="mt-2 text-center text-xs font-bold text-amber-800">
                    已找到房间「{preview.roomName}」（{preview.seatedCount}/{preview.maxPlayers} 人）
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={connecting}
                className="w-full rounded-2xl bg-amber-700 border-b-4 border-amber-900 py-3.5 text-base font-black text-white shadow-lg shadow-amber-900/20 hover:bg-amber-800 active:border-b-0 active:translate-y-0.5 transition disabled:opacity-50"
              >
                {connecting ? '正在进入房间…' : '立即加入烘焙桌'}
              </button>
            </form>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-amber-900/50">
          {IS_P2P_MODE
            ? '支持 2~9 人迈阿密曲奇派对 · 好友直连免服务器 · 进行中房主请保持网页开启'
            : '支持 2~9 人迈阿密曲奇派对 · 服务端实时同步 · 断线刷新自动重连'}
        </p>
        <p className="mt-1 text-center text-[10px] text-slate-400/80">
          本应用仅用于好友休闲娱乐，游戏内饼干仅为虚拟计分，严禁用于任何违法违规用途
        </p>
      </div>
      {rulesOpen && <RulesModal onClose={() => setRulesOpen(false)} />}
    </div>
  );
}
