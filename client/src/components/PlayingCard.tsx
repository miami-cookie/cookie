import type { Card, Rank, Suit } from '@shared/types';

const RANK_LABELS: Record<Rank, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export interface CardSuitMeta {
  symbol: string;
  label: string;
  bg: string;
  textureCls: string;
  border: string;
  innerBorder: string;
  text: string;
}

export const SUIT_META: Record<Suit, CardSuitMeta> = {
  spades: {
    symbol: '♠',
    label: '黑桃',
    bg: 'bg-[#FFFDF9]',
    textureCls: 'card-face-texture',
    border: 'border-[#DFCCB7]',
    innerBorder: 'border-amber-900/10',
    text: 'text-[#2B211C]',
  },
  hearts: {
    symbol: '♥',
    label: '红心',
    bg: 'bg-[#FFFDFC]',
    textureCls: 'card-face-texture-red',
    border: 'border-[#F3C6CE]',
    innerBorder: 'border-rose-400/15',
    text: 'text-rose-600',
  },
  clubs: {
    symbol: '♣',
    label: '梅花',
    bg: 'bg-[#FFFDF9]',
    textureCls: 'card-face-texture',
    border: 'border-[#DFCCB7]',
    innerBorder: 'border-amber-900/10',
    text: 'text-[#2B211C]',
  },
  diamonds: {
    symbol: '♦',
    label: '方片',
    bg: 'bg-[#FFFDFC]',
    textureCls: 'card-face-texture-red',
    border: 'border-[#F3C6CE]',
    innerBorder: 'border-rose-400/15',
    text: 'text-rose-600',
  },
};

interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  highlighted?: boolean;
  dimmed?: boolean;
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'w-6 h-8 sm:w-8 sm:h-11 rounded-lg sm:rounded-xl',
  sm: 'w-9 h-12 sm:w-11 sm:h-15 rounded-xl',
  md: 'w-11 h-[60px] sm:w-15 sm:h-[82px] rounded-2xl',
  lg: 'w-12 h-[66px] sm:w-[68px] sm:h-[92px] rounded-2xl',
};

/**
 * Textured warm artisan card with classic ♠ ♥ ♦ ♣ suit logos and subtle linen/dot pattern.
 */
export function PlayingCard({
  card,
  faceDown = false,
  size = 'md',
  highlighted = false,
  dimmed = false,
  className = '',
}: PlayingCardProps) {
  const sizeCls = SIZE_CLASSES[size];

  if (faceDown || !card) {
    return (
      <div
        className={`${sizeCls} cookie-card-back relative flex shrink-0 select-none items-center justify-center border-2 border-[#FFF8EE] shadow-md transition-transform ${
          dimmed ? 'opacity-50' : ''
        } ${className}`}
      >
        <div className="absolute inset-[2px] rounded-[inherit] border border-white/45" />
        <span className={size === 'xs' ? 'text-[9px]' : 'text-sm'}>🍪</span>
      </div>
    );
  }

  const meta = SUIT_META[card.suit];
  const rankText = RANK_LABELS[card.rank];

  return (
    <div
      className={`${sizeCls} ${meta.bg} ${meta.textureCls} ${meta.text} animate-card-pop relative flex shrink-0 select-none flex-col items-center justify-center gap-0.5 sm:gap-1 px-0.5 sm:px-1 font-black border-2 transition-all shadow-[0_3px_0_rgba(120,68,24,0.12),0_4px_10px_rgba(120,68,24,0.10)] ${
        highlighted
          ? 'border-amber-400 ring-2 ring-amber-400 -translate-y-1.5 shadow-[0_6px_16px_rgba(245,158,11,0.45)]'
          : meta.border
      } ${dimmed ? 'opacity-45 grayscale-[30%]' : ''} ${className}`}
    >
      {/* Delicate inner hairline frame */}
      <div
        className={`pointer-events-none absolute inset-[2px] sm:inset-[3px] rounded-[calc(inherit-2px)] border ${meta.innerBorder}`}
      />

      {/* Subtle corner watermark suit on md/lg */}
      {(size === 'md' || size === 'lg') && (
        <span className="pointer-events-none absolute top-0.5 left-1 text-[9px] sm:text-[10px] opacity-35 leading-none">
          {meta.symbol}
        </span>
      )}

      {/* Bold rank */}
      <span
        className={`relative z-10 leading-none tracking-tight ${
          size === 'xs'
            ? 'text-[10px] sm:text-xs'
            : size === 'sm'
              ? 'text-xs sm:text-sm'
              : size === 'md'
                ? 'text-base sm:text-xl'
                : 'text-lg sm:text-2xl'
        }`}
      >
        {rankText}
      </span>

      {/* Crisp suit logo */}
      <span
        className={`relative z-10 leading-none ${
          size === 'xs'
            ? 'text-xs sm:text-sm'
            : size === 'sm'
              ? 'text-base sm:text-lg'
              : size === 'md'
                ? 'text-xl sm:text-3xl'
                : 'text-2xl sm:text-4xl'
        }`}
      >
        {meta.symbol}
      </span>
    </div>
  );
}
