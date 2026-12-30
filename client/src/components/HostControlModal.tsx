import { useState } from 'react';
import type { RoomStateView } from '@shared/types';
import { Coins, Crown, Flag, RotateCcw, X } from 'lucide-react';

interface HostControlModalProps {
  room: RoomStateView;
  onRebuy: (targetPlayerId: string, amount: number) => void;
  onEndGame: () => void;
  onResetGame: () => void;
  onClose: () => void;
}

export function HostControlModal({
  room,
  onRebuy,
  onEndGame,
  onResetGame,
  onClose,
}: HostControlModalProps) {
  const [amounts, setAmounts] = useState<Record<string, number>>({});

  const bustedPlayers = room.players.filter((p) => p.status === 'busted');

  const getAmount = (pid: string) => amounts[pid] ?? room.config.initialChips;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-3xl bg-white p-6 shadow-2xl border border-emerald-100 animate-card-pop">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-black text-slate-800">房主管理台</h3>
              <p className="text-xs text-slate-500">管理好友补充饼干与对局进度</p>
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

        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          {/* Rebuy Section */}
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-sm font-black text-emerald-900 flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-amber-500" />
                饼干吃光玩家补充饼干
              </h4>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  room.config.allowHostRebuy
                    ? 'bg-emerald-200 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {room.config.allowHostRebuy ? '已开启' : '未开启'}
              </span>
            </div>

            {!room.config.allowHostRebuy ? (
              <p className="text-xs text-slate-500">本房间建房时关闭了房主补充饼干功能。</p>
            ) : bustedPlayers.length === 0 ? (
              <p className="text-xs text-slate-500">目前暂无饼干吃光的玩家。</p>
            ) : (
              <div className="space-y-2.5">
                {bustedPlayers.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-2 rounded-2xl bg-white p-3 border border-emerald-100 shadow-xs"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xl">{p.avatar}</span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-slate-800">
                            {p.nickname}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            累计领取 {p.totalBuyIn} 🍪 · 补充 {p.rebuyCount} 次
                          </div>
                        </div>
                      </div>
                      {p.pendingRebuyAmount > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          待生效 +{p.pendingRebuyAmount}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={room.config.bigBlind}
                        step={room.config.bigBlind * 5}
                        value={getAmount(p.id)}
                        onChange={(e) =>
                          setAmounts((prev) => ({
                            ...prev,
                            [p.id]: Math.max(0, Math.floor(Number(e.target.value))),
                          }))
                        }
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => onRebuy(p.id, getAmount(p.id))}
                        className="rounded-xl bg-amber-400 border-b-2 border-amber-600 px-4 py-1.5 text-xs font-black text-amber-950 active:translate-y-0.5 transition"
                      >
                        给TA加饼干
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="mt-2.5 text-[11px] text-amber-800/80">
              说明：若当前轮正在进行中，补充的饼干将在下一轮自动生效并计入该玩家的总领饼干数。
            </p>
          </div>

          {/* Room Rules Summary */}
          <div className="rounded-2xl bg-amber-50/40 border border-amber-100 p-3.5 text-xs text-slate-600 space-y-1">
            <div className="font-bold text-slate-700 mb-1">当前房间规则</div>
            <div>
              • 每人初始饼干：{room.config.initialChips} 🍪 · 当前底盘：{room.currentSmallBlind}/
              {room.currentBigBlind}
            </div>
            <div>
              • 底盘模式：
              {room.config.blindMode === 'escalating'
                ? `每 ${room.config.blindIntervalHands} 轮自动翻倍`
                : '全程固定底盘'}
            </div>
            <div>
              • 总轮数：{room.config.totalHands ? `${room.config.totalHands} 轮` : '不限轮数'} ·
              上限 {room.config.maxPlayers} 人
            </div>
            <div>
              • 行动限时：
              {room.config.turnTimeoutSec > 0 ? `${room.config.turnTimeoutSec} 秒` : '不限时'}
            </div>
          </div>
        </div>

        {/* Bottom Host Actions */}
        <div className="mt-5 grid grid-cols-2 gap-2.5 pt-3 border-t border-slate-100">
          {room.phase !== 'lobby' && room.phase !== 'finished' && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm('确定提前结束本场对局并查看饼干排行？')) {
                  onEndGame();
                  onClose();
                }
              }}
              className="rounded-2xl bg-rose-50 border border-rose-200 py-2.5 text-xs font-extrabold text-rose-600 hover:bg-rose-100 transition flex items-center justify-center gap-1.5"
            >
              <Flag className="w-4 h-4" />
              提前结束本场
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (window.confirm('确定重置本房间并回到大厅准备新一局？')) {
                onResetGame();
                onClose();
              }
            }}
            className={`${
              room.phase !== 'lobby' && room.phase !== 'finished' ? '' : 'col-span-2'
            } rounded-2xl bg-emerald-50 border border-emerald-200 py-2.5 text-xs font-extrabold text-emerald-700 hover:bg-emerald-100 transition flex items-center justify-center gap-1.5`}
          >
            <RotateCcw className="w-4 h-4" />
            重置再来一局
          </button>
        </div>
      </div>
    </div>
  );
}
