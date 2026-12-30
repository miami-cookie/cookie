import type { SettlementEntry } from '@shared/types';
import { Home, RotateCcw, Trophy } from 'lucide-react';

interface SettlementModalProps {
  roomName: string;
  handsPlayed: number;
  entries: SettlementEntry[];
  isHost: boolean;
  onPlayAgain: () => void;
  onBackHome: () => void;
}

const MEDALS = ['🥇', '🥈', '🥉'];

export function SettlementModal({
  roomName,
  handsPlayed,
  entries,
  isHost,
  onPlayAgain,
  onBackHome,
}: SettlementModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-3xl bg-white p-6 shadow-2xl border-2 border-amber-200 animate-card-pop">
        <div className="text-center mb-4">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-500">
            <Trophy className="w-7 h-7" />
          </div>
          <h2 className="text-xl font-black text-slate-800">🍪 本场饼干排行榜</h2>
          <p className="text-xs font-medium text-slate-500 mt-0.5">
            {roomName} · 共完成 {handsPlayed} 轮烘焙比拼
          </p>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {entries.map((entry, idx) => {
            const isPositive = entry.netProfit > 0;
            const isNegative = entry.netProfit < 0;
            return (
              <div
                key={entry.playerId}
                className={`flex items-center justify-between rounded-2xl p-3 border ${
                  idx === 0
                    ? 'bg-amber-50/90 border-amber-200'
                    : 'bg-slate-50/80 border-slate-100'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 text-center text-base font-black text-slate-400 shrink-0">
                    {MEDALS[idx] ?? `#${idx + 1}`}
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl shadow-xs border border-slate-100 shrink-0">
                    {entry.avatar}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-black text-slate-800">
                      {entry.nickname}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      剩余 {entry.finalChips.toLocaleString()} 🍪 · 总领{' '}
                      {entry.totalBuyIn.toLocaleString()} 🍪
                      {entry.rebuyCount > 0 ? ` (补充${entry.rebuyCount}次)` : ''}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 ml-2">
                  <div
                    className={`text-base font-black ${
                      isPositive
                        ? 'text-emerald-600'
                        : isNegative
                          ? 'text-rose-500'
                          : 'text-slate-500'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {entry.netProfit.toLocaleString()}
                  </div>
                  <div className="text-[10px] font-bold text-slate-400">
                    抱走 {entry.handsWon} 轮
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onBackHome}
            className="flex-1 rounded-2xl bg-slate-100 py-3 text-sm font-bold text-slate-600 hover:bg-slate-200 transition flex items-center justify-center gap-1.5"
          >
            <Home className="w-4 h-4" />
            返回首页
          </button>
          {isHost ? (
            <button
              type="button"
              onClick={onPlayAgain}
              className="flex-[1.5] rounded-2xl bg-emerald-500 border-b-4 border-emerald-700 py-3 text-sm font-black text-white shadow-md active:border-b-0 active:translate-y-0.5 transition flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              房主再来一局
            </button>
          ) : (
            <div className="flex-[1.5] rounded-2xl bg-emerald-50 py-3 text-center text-xs font-bold text-emerald-700 flex items-center justify-center">
              等待房主开启下一局…
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
