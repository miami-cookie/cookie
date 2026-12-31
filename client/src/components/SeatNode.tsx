import type { Card, PlayerLastAction, PlayerView } from '@shared/types';
import { PlayingCard } from './PlayingCard';

function formatLastAction(action?: PlayerLastAction): { text: string; tone: string } | null {
  if (!action) return null;
  switch (action.type) {
    case 'fold':
      return { text: '不要了', tone: 'bg-stone-200/90 text-stone-600' };
    case 'check':
      return { text: '先等等', tone: 'bg-emerald-100 text-emerald-700' };
    case 'call':
      return { text: `跟同份 ${action.amount ?? ''}`, tone: 'bg-sky-100 text-sky-700' };
    case 'bet':
      return { text: `放饼干 ${action.amount ?? ''}`, tone: 'bg-amber-100 text-amber-800' };
    case 'raise':
      return { text: `再加料 ${action.amount ?? ''}`, tone: 'bg-amber-200 text-amber-900' };
    case 'all_in':
      return { text: '全端上!', tone: 'bg-rose-500 text-white' };
    case 'post_sb':
      return { text: `小垫 ${action.amount ?? ''}`, tone: 'bg-sky-50 text-sky-700' };
    case 'post_bb':
      return { text: `大垫 ${action.amount ?? ''}`, tone: 'bg-violet-50 text-violet-700' };
    default:
      return null;
  }
}

function cardMatchesBest(card: Card, bestFive?: Card[]): boolean {
  if (!bestFive) return false;
  return bestFive.some((b) => b.rank === card.rank && b.suit === card.suit);
}

interface SeatNodeProps {
  player: PlayerView;
  isSelf: boolean;
  isWinner: boolean;
  isSpeaking?: boolean;
  winningBestFive?: Card[];
  turnCountdownSec: number | null;
  compact?: boolean;
}

export function SeatNode({
  player,
  isSelf,
  isWinner,
  isSpeaking = false,
  winningBestFive,
  turnCountdownSec,
  compact = false,
}: SeatNodeProps) {
  const isFolded = player.status === 'folded';
  const actionBadge = formatLastAction(player.lastAction);
  const actionAlreadyShowsBet =
    player.lastAction !== undefined &&
    player.lastAction.amount !== undefined &&
    player.lastAction.amount > 0;

  return (
    <div
      className={`relative flex flex-col items-center select-none transition-all duration-200 ${
        isFolded ? 'opacity-60' : ''
      } ${player.isTurn ? 'z-30 sm:scale-[1.05]' : ''}`}
    >
      {/* Active Speaking Wave Badge */}
      {isSpeaking && (
        <div className="animate-gentle-bob mb-0.5 flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[9px] sm:text-[10px] font-black text-white shadow-md border border-white whitespace-nowrap">
          <span>🔊</span>
          <span>说话中…</span>
        </div>
      )}

      {/* Prominent Active Turn Floating Badge */}
      {player.isTurn && !isSpeaking && (
        <div className="animate-gentle-bob mb-0.5 sm:mb-1 flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-400 px-2 py-0.5 sm:px-2.5 text-[9px] sm:text-[11px] font-black text-amber-950 shadow-md border border-white whitespace-nowrap">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-white animate-ping" />
          <span>{turnCountdownSec !== null ? `行动 ${turnCountdownSec}s` : '行动中'}</span>
        </div>
      )}

      {/* Opponent Hole Cards (Self cards are shown larger in bottom HUD) */}
      {!isSelf && (player.holeCards || player.hasCards) && (
        <div className="mb-0.5 sm:mb-1 flex -space-x-1.5 sm:-space-x-2">
          {player.holeCards ? (
            player.holeCards.map((card, i) => (
              <PlayingCard
                key={i}
                card={card}
                size={compact ? 'xs' : 'sm'}
                highlighted={isWinner && cardMatchesBest(card, winningBestFive)}
                dimmed={isFolded}
              />
            ))
          ) : (
            <>
              <PlayingCard faceDown size="xs" dimmed={isFolded} />
              <PlayingCard faceDown size="xs" dimmed={isFolded} />
            </>
          )}
        </div>
      )}

      {/* Main Seat Card */}
      <div
        className={`relative flex items-center gap-1 sm:gap-2 rounded-xl sm:rounded-2xl px-1.5 py-1 sm:px-2.5 sm:py-2 backdrop-blur-sm border-2 transition-all ${
          compact
            ? 'min-w-[74px] max-w-[92px] sm:min-w-[98px] sm:max-w-[122px]'
            : 'min-w-[82px] max-w-[106px] sm:min-w-[108px] sm:max-w-[146px]'
        } ${
          isWinner
            ? 'bg-amber-50/95 border-amber-400 ring-2 ring-amber-300/80 shadow-[0_6px_16px_rgba(15,23,42,0.14)]'
            : player.isTurn
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-300 animate-turn-pulse'
              : isSelf
                ? 'bg-white/95 border-emerald-400 shadow-[0_6px_16px_rgba(15,23,42,0.14)]'
                : 'bg-white/95 border-white/90 shadow-[0_6px_16px_rgba(15,23,42,0.14)]'
        }`}
      >
        {/* Avatar with Turn Spotlight Halo */}
        <div className="relative shrink-0">
          {player.isTurn && (
            <span className="pointer-events-none absolute -inset-1 rounded-full bg-amber-400/50 animate-ping" />
          )}
          <div
            className={`relative flex h-6 w-6 sm:h-9 sm:w-9 items-center justify-center rounded-full text-sm sm:text-xl transition-transform ${
              player.isTurn
                ? 'bg-gradient-to-br from-amber-200 to-orange-200 ring-2 ring-amber-500 scale-105 shadow-sm'
                : 'bg-emerald-50 border border-emerald-100'
            }`}
          >
            <span>{player.avatar}</span>
            {player.isTurn && (
              <span
                title="正在做决定"
                className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 sm:h-4 sm:w-4 items-center justify-center rounded-full bg-orange-500 text-[8px] sm:text-[9px] text-white shadow ring-1 sm:ring-2 ring-white"
              >
                ⚡
              </span>
            )}
            {!player.connected && !player.isTurn && (
              <span
                title="暂时离线"
                className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full bg-slate-400 ring-1 sm:ring-2 ring-white"
              />
            )}
            {player.isHost && (
              <span
                title="房主"
                className="absolute -top-1.5 -left-1 rounded-full bg-amber-400 px-1 text-[7px] sm:text-[8px] font-extrabold text-amber-950 shadow-sm"
              >
                房
              </span>
            )}
          </div>
        </div>

        {/* Name & Chips */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-0.5">
            <span className="truncate text-[10px] sm:text-xs font-bold text-slate-800 leading-tight">
              {player.nickname}
            </span>
          </div>
          <div className="flex items-center gap-0.5 text-[10px] sm:text-xs font-extrabold text-emerald-700 leading-tight mt-0.5">
            <span className="text-[9px] sm:text-[11px] shrink-0">🍪</span>
            <span className="truncate">{player.chips.toLocaleString()}</span>
          </div>
        </div>

        {/* Position Pills (主厨 / 小垫 / 大垫) */}
        <div className="absolute -top-2 right-0.5 sm:-top-2.5 sm:right-1.5 flex items-center gap-0.5">
          {player.isDealer && (
            <span
              title="主厨"
              className="flex h-4 w-4 sm:h-5 sm:w-5 items-center justify-center rounded-full bg-amber-400 text-[8px] sm:text-[10px] font-black text-amber-950 shadow border border-white"
            >
              厨
            </span>
          )}
          {player.isSmallBlind && (
            <span className="rounded-full bg-sky-500 px-1 sm:px-1.5 py-0.2 sm:py-0.5 text-[8px] sm:text-[9px] font-bold text-white shadow border border-white leading-tight">
              小垫
            </span>
          )}
          {player.isBigBlind && (
            <span className="rounded-full bg-violet-500 px-1 sm:px-1.5 py-0.2 sm:py-0.5 text-[8px] sm:text-[9px] font-bold text-white shadow border border-white leading-tight">
              大垫
            </span>
          )}
        </div>
      </div>

      {/* Showdown hand label or Win amount or Current street bet */}
      <div className="mt-0.5 sm:mt-1 flex flex-wrap items-center justify-center gap-0.5 sm:gap-1">
        {player.wonAmount && player.wonAmount > 0 ? (
          <span className="rounded-full bg-amber-400 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-xs font-black text-amber-950 shadow whitespace-nowrap">
            +{player.wonAmount.toLocaleString()}
            {player.evaluatedHand ? ` · ${player.evaluatedHand.labelZh}` : ''}
          </span>
        ) : player.evaluatedHand ? (
          <span className="rounded-full bg-white/90 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold text-slate-700 shadow-sm whitespace-nowrap">
            {player.evaluatedHand.labelZh}
          </span>
        ) : actionBadge ? (
          <span
            className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold shadow-sm whitespace-nowrap ${actionBadge.tone}`}
          >
            {actionBadge.text}
          </span>
        ) : null}

        {player.currentBet > 0 && !player.wonAmount && !actionAlreadyShowsBet && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-900/80 px-1.5 sm:px-2 py-0.5 text-[9px] sm:text-[10px] font-bold text-amber-100 backdrop-blur-xs whitespace-nowrap">
            <span>🍪</span>
            <span>{player.currentBet}</span>
          </span>
        )}
      </div>
    </div>
  );
}
