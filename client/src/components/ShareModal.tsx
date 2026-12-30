import { useState } from 'react';
import { Check, Copy, Link2, Share2, X } from 'lucide-react';
import { buildRoomShareUrl, IS_P2P_MODE } from '../transport';
import { copyTextWithFallback } from '../utils/session';

interface ShareModalProps {
  roomCode: string;
  roomName: string;
  onClose: () => void;
}

export function ShareModal({ roomCode, roomName, onClose }: ShareModalProps) {
  const [copiedType, setCopiedType] = useState<'link' | 'invite' | 'code' | null>(null);
  const shareUrl = buildRoomShareUrl(roomCode);
  const inviteText = `🍪 来一起吃饼干啦！迈阿密曲奇「${roomName}」已开炉\n房间号：${roomCode}\n手机/电脑点开即玩：${shareUrl}`;

  const handleCopy = async (text: string, type: 'link' | 'invite' | 'code') => {
    const ok = await copyTextWithFallback(text);
    if (ok) {
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-emerald-100 animate-card-pop">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-800">邀请好友入桌</h3>
              <p className="text-xs text-slate-500">免安装，手机或电脑点链接直接开玩</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Big Room Code Box */}
        <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-4 text-center mb-4">
          <div className="text-xs font-bold text-emerald-700 mb-1">房间号</div>
          <div className="flex items-center justify-center gap-3">
            <span className="text-3xl font-black tracking-[0.22em] text-emerald-900">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={() => handleCopy(roomCode, 'code')}
              className="rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-emerald-700 shadow-xs border border-emerald-200 hover:bg-emerald-100 transition flex items-center gap-1"
            >
              {copiedType === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedType === 'code' ? '已复制' : '复制'}
            </button>
          </div>
        </div>

        {/* Share URL Box */}
        <div className="mb-4">
          <label className="block text-xs font-bold text-slate-500 mb-1.5">专属房间链接</label>
          <div className="flex items-center gap-2 rounded-2xl bg-slate-50 border border-slate-200 px-3 py-2.5">
            <Link2 className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="flex-1 bg-transparent text-xs font-medium text-slate-700 focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={() => handleCopy(shareUrl, 'link')}
              className="shrink-0 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 transition"
            >
              {copiedType === 'link' ? '已复制' : '复制链接'}
            </button>
          </div>
        </div>

        {/* One-click WeChat / Group invite copy */}
        <button
          type="button"
          onClick={() => handleCopy(inviteText, 'invite')}
          className="w-full rounded-2xl bg-emerald-500 border-b-4 border-emerald-700 py-3 text-sm font-black text-white shadow-md active:border-b-0 active:translate-y-0.5 transition flex items-center justify-center gap-2"
        >
          {copiedType === 'invite' ? (
            <>
              <Check className="w-4 h-4" />
              邀请文案已复制，快去发给微信好友吧！
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              一键复制完整邀请文案（发微信群推荐）
            </>
          )}
        </button>

        {IS_P2P_MODE ? (
          <p className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] leading-relaxed text-emerald-800">
            提示：当前为纯前端直连模式，对局期间<strong>房主请保持本网页开启</strong>（好友短暂切微信不影响）。
          </p>
        ) : window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' ? (
          <p className="mt-3 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
            提示：当前为本机地址（localhost）。若要发给异地好友，请使用公网部署链接或隧道地址访问。
          </p>
        ) : null}
      </div>
    </div>
  );
}
