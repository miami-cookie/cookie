import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '@shared/types';
import { MessageCircle, Send, Volume2, X } from 'lucide-react';
import { voicePlayer, type PlayingVoiceInfo } from '../utils/voice';

const QUICK_PHRASES = [
  '哈哈 😂',
  '漂亮 👏',
  '稳住 😎',
  '冲啊 🔥',
  '饼干归我 🍪',
  '快点啦 ⏰',
];

interface ChatPanelProps {
  messages: ChatMessage[];
  selfId: string;
  playingVoice: PlayingVoiceInfo | null;
  onSend: (text: string) => void;
  onClose: () => void;
}

export function ChatPanel({
  messages,
  selfId,
  playingVoice,
  onSend,
  onClose,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    onSend(clean);
    setText('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:justify-end bg-slate-900/35 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-sm h-[72vh] sm:h-[80vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-emerald-100 overflow-hidden animate-card-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-emerald-50/60">
          <div className="flex items-center gap-2 font-black text-slate-800">
            <MessageCircle className="w-5 h-5 text-emerald-600" />
            房间聊天 ({messages.length})
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 bg-slate-50/50">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-400 gap-1">
              <span className="text-2xl">💬</span>
              <span>还没有人发言，发句话活跃气氛吧！</span>
            </div>
          ) : (
            messages.map((msg) => {
              const isSelf = msg.senderId === selfId;
              const timeStr = new Date(msg.timestamp).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2 ${isSelf ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white border border-emerald-100 text-base shadow-2xs">
                    {msg.senderAvatar}
                  </div>
                  <div className={`max-w-[76%] flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
                    <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-bold text-slate-400">
                      <span>{msg.senderName}</span>
                      <span>{timeStr}</span>
                    </div>
                    {msg.audioDurationSec ? (
                      <button
                        type="button"
                        onClick={() => voicePlayer.replayClip(msg.id)}
                        disabled={!voicePlayer.hasClip(msg.id)}
                        className={`inline-flex items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs sm:text-sm font-bold shadow-2xs transition active:scale-95 disabled:opacity-55 ${
                          isSelf
                            ? 'bg-amber-600 text-white rounded-br-sm'
                            : 'bg-white text-amber-950 border border-amber-200 rounded-bl-sm'
                        } ${playingVoice?.messageId === msg.id ? 'ring-2 ring-amber-400 animate-pulse' : ''}`}
                      >
                        <Volume2 className="w-4 h-4 shrink-0" />
                        <span>
                          {playingVoice?.messageId === msg.id
                            ? `播放中 ${msg.audioDurationSec}"`
                            : `语音 ${msg.audioDurationSec}"`}
                        </span>
                      </button>
                    ) : (
                      <div
                        className={`rounded-2xl px-3 py-1.5 text-xs sm:text-sm leading-relaxed break-words shadow-2xs ${
                          isSelf
                            ? 'bg-amber-600 text-white rounded-br-sm'
                            : 'bg-white text-slate-700 border border-slate-100 rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Quick Phrases */}
        <div className="px-3 pt-2 pb-1.5 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
          {QUICK_PHRASES.map((phrase) => (
            <button
              key={phrase}
              type="button"
              onClick={() => onSend(phrase)}
              className="shrink-0 rounded-full bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 transition active:scale-95"
            >
              {phrase}
            </button>
          ))}
        </div>

        {/* Input Row */}
        <form
          onSubmit={handleSubmit}
          className="px-3 pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white flex items-center gap-2"
        >
          <input
            type="text"
            maxLength={120}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="输入聊天内容…"
            className="flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-400"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-sm hover:bg-emerald-600 active:scale-95 transition disabled:opacity-40"
            title="发送"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
