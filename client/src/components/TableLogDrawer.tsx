import type { RoomStateView } from '@shared/types';
import { Eye, ScrollText, Users, X } from 'lucide-react';

interface TableLogDrawerProps {
  room: RoomStateView;
  onClose: () => void;
}

export function TableLogDrawer({ room, onClose }: TableLogDrawerProps) {
  const spectators = room.players.filter((p) => p.seatIndex === null);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-xs">
      <div className="w-full max-w-sm h-full bg-white shadow-2xl flex flex-col animate-card-pop">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2 font-black text-slate-800">
            <ScrollText className="w-5 h-5 text-amber-600" />
            烘焙记录 & 成员
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-100 bg-emerald-50/40">
          <div className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            在桌玩家 ({room.players.filter((p) => p.seatIndex !== null).length}/{room.config.maxPlayers})
          </div>
          <div className="flex flex-wrap gap-1.5">
            {room.players
              .filter((p) => p.seatIndex !== null)
              .map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-slate-700 border border-emerald-100 shadow-2xs"
                >
                  <span>{p.avatar}</span>
                  <span>{p.nickname}</span>
                  <span className="text-emerald-600">🍪{p.chips}</span>
                </span>
              ))}
          </div>

          {spectators.length > 0 && (
            <div className="mt-3">
              <div className="text-xs font-bold text-slate-500 mb-1.5 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                旁观席 ({spectators.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {spectators.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600"
                  >
                    <span>{p.avatar}</span>
                    <span>{p.nickname}</span>
                    {p.status === 'busted' && (
                      <span className="text-[10px] text-rose-500 font-bold">饼干吃光</span>
                    )}
                    {p.pendingRebuyAmount > 0 && (
                      <span className="text-[10px] text-amber-600 font-bold">下局加饼干</span>
                    )}
                    {p.pendingJoinSeat !== null && (
                      <span className="text-[10px] text-emerald-600 font-bold">下局入座</span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {[...room.logs].reverse().map((log) => (
            <div
              key={log.id}
              className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                log.type === 'win'
                  ? 'bg-amber-50 text-amber-900 font-bold border border-amber-200'
                  : log.type === 'rebuy'
                    ? 'bg-violet-50 text-violet-900 font-semibold border border-violet-100'
                    : log.type === 'deal'
                      ? 'bg-emerald-50 text-emerald-800 font-semibold'
                      : 'bg-slate-50 text-slate-600'
              }`}
            >
              {log.handNumber > 0 && (
                <span className="mr-1.5 inline-block rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
                  #{log.handNumber}
                </span>
              )}
              {log.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
