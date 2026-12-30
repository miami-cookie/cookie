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

export interface CookieFlavorMeta {
  emoji: string;
  label: string;
  bg: string;
  border: string;
  text: string;
  pillBg: string;
}

export const FLAVOR_META: Record<Suit, CookieFlavorMeta> = {
  spades: {
    emoji: '🍫',
    label: '可可',
    bg: 'bg-[#FBF3EB]',
    border: 'border-[#D9B696]',
    text: 'text-[#6B3E26]',
    pillBg: 'bg-[#F0DEC9]',
  },
  hearts: {
    emoji: '🍓',
    label: '草莓',
    bg: 'bg-[#FFF1F4]',
    border: 'border-[#FBC2CE]',
    text: 'text-[#BE123C]',
    pillBg: 'bg-[#FFE0E8]',
  },
  clubs: {
    emoji: '🍵',
    label: '抹茶',
    bg: 'bg-[#EEFBF4]',
    border: 'border-[#9CE0BE]',
    text: 'text-[#047857]',
    pillBg: 'bg-[#D2F4E3]',
  },
  diamonds: {
    emoji: '🍋',
    label: '柠檬',
    bg: 'bg-[#FFFBEB]',
    border: 'border-[#F7D774]',
    text: 'text-[#B45309]',
    pillBg: 'bg-[#FEF0B8]',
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
 * Dessert Flavor Card: rounded pastel cookie-flavor card using 🍫🍓🍵🍋
 * with clean rank display (completely distinct from casino poker cards).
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

  const flavor = FLAVOR_META[card.suit];
  const rankText = RANK_LABELS[card.rank];

  return (
    <div
      className={`${sizeCls} ${flavor.bg} ${flavor.text} animate-card-pop relative flex shrink-0 select-none flex-col items-center justify-between py-1 px-0.5 sm:py-1.5 sm:px-1 font-black border-2 transition-all shadow-[0_3px_0_rgba(120,68,24,0.12),0_4px_10px_rgba(120,68,24,0.10)] ${
        highlighted
          ? 'border-amber-400 ring-2 ring-amber-400 -translate-y-1.5 shadow-[0_6px_16px_rgba(245,158,11,0.45)]'
          : flavor.border
      } ${dimmed ? 'opacity-45 grayscale-[30%]' : ''} ${className}`}
    >
      {/* Top bold rank pill */}
      <span
        className={`leading-none tracking-tight ${
          size === 'xs'
            ? 'text-[10px] sm:text-xs'
            : size === 'sm'
              ? 'text-xs sm:text-sm'
              : size === 'md'
                ? 'text-sm sm:text-lg'
                : 'text-base sm:text-xl'
        }`}
      >
        {rankText}
      </span>

      {/* Center cookie flavor icon */}
      <span
        className={`leading-none ${
          size === 'xs'
            ? 'text-[11px] sm:text-sm'
            : size === 'sm'
              ? 'text-base sm:text-lg'
              : size === 'md'
                ? 'text-lg sm:text-2xl'
                : 'text-xl sm:text-3xl'
        }`}
      >
        {flavor.emoji}
      </span>

      {/* Bottom flavor label tag on md/lg */}
      {(size === 'md' || size === 'lg') && (
        <span
          className={`${flavor.pillBg} rounded-full px-1.5 py-[1px] text-[8px] sm:text-[9px] font-extrabold leading-tight`}
        >
          {flavor.label}
        </span>
      )}
    </div>
  );
}
