import { useEffect, useState } from 'react';
import type { ActionOptions, PlayerActionType } from '@shared/types';
import { ChevronUp, Flame, XCircle } from 'lucide-react';

interface ActionBarProps {
  options: ActionOptions;
  potTotal: number;
  currentBetToMatch: number;
  myCurrentBet: number;
  bigBlind: number;
  disabled?: boolean;
  onAction: (action: PlayerActionType, amount?: number) => void;
}

export function ActionBar({
  options,
  potTotal,
  currentBetToMatch,
  myCurrentBet,
  bigBlind,
  disabled = false,
  onAction,
}: ActionBarProps) {
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [raiseAmount, setRaiseAmount] = useState(options.minRaiseTo);

  const canBetOrRaise = options.canBet || options.canRaise;
  const raiseActionType: PlayerActionType = options.canBet ? 'bet' : 'raise';

  useEffect(() => {
    setRaiseAmount(options.minRaiseTo);
    setRaiseOpen(false);
  }, [options.minRaiseTo, options.maxRaiseTo, options.canBet, options.canRaise]);

  const clampRaise = (val: number) =>
    Math.min(options.maxRaiseTo, Math.max(options.minRaiseTo, Math.round(val)));

  const effectivePot = Math.max(potTotal, bigBlind * 2);
  const halfPot = clampRaise(currentBetToMatch + Math.max(effectivePot * 0.5, bigBlind));
  const twoThirdPot = clampRaise(currentBetToMatch + Math.max(effectivePot * 0.67, bigBlind));
  const fullPot = clampRaise(currentBetToMatch + Math.max(effectivePot, bigBlind));

  const presets = [
    { label: '最小', value: options.minRaiseTo },
    { label: '半盘', value: halfPot },
    { label: '大半盘', value: twoThirdPot },
    { label: '满盘', value: fullPot },
    { label: '全端上', value: options.maxRaiseTo },
  ].filter(
    (item, idx, arr) =>
      item.value >= options.minRaiseTo &&
      item.value <= options.maxRaiseTo &&
      arr.findIndex((x) => x.value === item.value) === idx
  );

  const step = Math.max(
    1,
    Math.min(bigBlind, Math.floor((options.maxRaiseTo - options.minRaiseTo) / 20) || 1)
  );

  return (
    <div className="w-full max-w-xl mx-auto">
      {/* Expandable Add-Cookies Drawer */}
      {raiseOpen && canBetOrRaise && (
        <div className="mb-2.5 rounded-2xl bg-[#FFFDF9] backdrop-blur-md p-3 shadow-xl border border-amber-200 animate-card-pop">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-amber-900/70">
              {options.canBet ? '选择放入饼干数' : '选择加料至'}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-amber-800/60">目标饼干</span>
              <input
                type="number"
                min={options.minRaiseTo}
                max={options.maxRaiseTo}
                value={raiseAmount}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) setRaiseAmount(v);
                }}
                onBlur={() => setRaiseAmount((v) => clampRaise(v))}
                className="w-24 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-right text-sm font-black text-amber-950 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
            </div>
          </div>

          <input
            type="range"
            min={options.minRaiseTo}
            max={options.maxRaiseTo}
            step={step}
            value={clampRaise(raiseAmount)}
            onChange={(e) => setRaiseAmount(Number(e.target.value))}
            className="cookie-slider w-full mb-3"
          />

          <div className="flex flex-wrap items-center gap-1.5 mb-3">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setRaiseAmount(p.value)}
                className={`flex-1 min-w-[54px] rounded-xl py-1.5 text-xs font-bold transition ${
                  raiseAmount === p.value
                    ? 'bg-amber-400 text-amber-950 shadow-sm'
                    : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setRaiseOpen(false)}
              className="w-24 rounded-xl bg-stone-100 py-2.5 text-sm font-bold text-stone-600 active:scale-95 transition"
            >
              取消
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                const target = clampRaise(raiseAmount);
                if (target >= options.maxRaiseTo && options.canAllIn) {
                  onAction('all_in');
                } else {
                  onAction(raiseActionType, target);
                }
                setRaiseOpen(false);
              }}
              className="flex-1 rounded-xl bg-amber-400 border-b-4 border-amber-600 py-2.5 text-sm font-black text-amber-950 shadow active:border-b-0 active:translate-y-0.5 transition disabled:opacity-50"
            >
              确认{options.canBet ? '放饼干' : '加料至'} {clampRaise(raiseAmount)} 🍪
              {clampRaise(raiseAmount) - myCurrentBet > 0 && (
                <span className="ml-1 text-xs font-bold opacity-80">
                  (放 {clampRaise(raiseAmount) - myCurrentBet} 块)
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Main Action Pill Row */}
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 sm:gap-2">
        {/* Fold -> 不要了 */}
        <button
          type="button"
          disabled={disabled || !options.canFold}
          onClick={() => onAction('fold')}
          className="flex flex-col items-center justify-center rounded-xl sm:rounded-2xl bg-rose-50 border border-rose-200 border-b-3 sm:border-b-4 border-b-rose-300 py-2 sm:py-2.5 px-2 text-rose-600 font-extrabold active:border-b active:translate-y-0.5 transition disabled:opacity-40"
        >
          <span className="text-xs sm:text-base flex items-center gap-1">
            <XCircle className="w-4 h-4 hidden sm:inline" />
            不要了
          </span>
        </button>

        {/* Check (先等等) or Call (跟同份) */}
        {options.canCheck ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAction('check')}
            className="flex flex-col items-center justify-center rounded-xl sm:rounded-2xl bg-emerald-500 border-b-3 sm:border-b-4 border-emerald-700 py-2 sm:py-2.5 px-2 text-white font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40"
          >
            <span className="text-xs sm:text-base">先等等</span>
          </button>
        ) : options.canCall ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAction('call')}
            className="flex flex-col items-center justify-center rounded-xl sm:rounded-2xl bg-emerald-500 border-b-3 sm:border-b-4 border-emerald-700 py-2 sm:py-2.5 px-2 text-white font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40"
          >
            <span className="text-xs sm:text-base">跟同份 {options.callAmount}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled || !options.canAllIn}
            onClick={() => onAction('all_in')}
            className="flex flex-col items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-b from-orange-500 to-rose-500 border-b-3 sm:border-b-4 border-rose-700 py-2 sm:py-2.5 px-2 text-white font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40"
          >
            <span className="text-xs sm:text-base flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              全端上 {options.allInAmount}
            </span>
          </button>
        )}

        {/* Bet (放饼干) / Raise (再加料) */}
        {canBetOrRaise ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setRaiseOpen((v) => !v)}
            className={`flex flex-col items-center justify-center rounded-xl sm:rounded-2xl border-b-3 sm:border-b-4 py-2 sm:py-2.5 px-2 font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40 ${
              raiseOpen
                ? 'bg-amber-500 border-amber-700 text-white'
                : 'bg-amber-400 border-amber-600 text-amber-950'
            }`}
          >
            <span className="text-xs sm:text-base flex items-center gap-0.5">
              {options.canBet ? '放饼干' : '再加料'}
              <ChevronUp
                className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform ${raiseOpen ? 'rotate-180' : ''}`}
              />
            </span>
            <span className="hidden sm:block text-[10px] font-semibold opacity-80">
              {options.minRaiseTo}+ 🍪
            </span>
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled || !options.canAllIn}
            onClick={() => onAction('all_in')}
            className="flex flex-col items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-b from-orange-500 to-rose-500 border-b-3 sm:border-b-4 border-rose-700 py-2 sm:py-2.5 px-2 text-white font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40"
          >
            <span className="text-xs sm:text-base flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              全端上 {options.allInAmount}
            </span>
          </button>
        )}

        {/* Desktop quick All-In 4th button */}
        <button
          type="button"
          disabled={disabled || !options.canAllIn}
          onClick={() => onAction('all_in')}
          className="hidden sm:flex flex-col items-center justify-center rounded-2xl bg-gradient-to-b from-orange-500 to-rose-500 border-b-4 border-rose-700 py-2.5 px-2 text-white font-extrabold shadow-sm active:border-b-0 active:translate-y-0.5 transition disabled:opacity-40"
        >
          <span className="text-base flex items-center gap-1">
            <Flame className="w-4 h-4" />
            全端上
          </span>
          <span className="text-[10px] font-semibold opacity-85">
            {options.allInAmount} 🍪
          </span>
        </button>
      </div>
    </div>
  );
}
