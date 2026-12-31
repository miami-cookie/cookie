import type { Card, Rank, Suit } from '../../shared/types.js';

export const SUITS: readonly Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/**
 * Cryptographically secure uniform integer in [0, maxExclusive) that works
 * identically in Node.js (v19+) and all modern browsers via Web Crypto API.
 */
export function secureRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const maxUint32 = 0xffffffff;
  const limit = maxUint32 - ((maxUint32 + 1) % maxExclusive);
  const buf = new Uint32Array(1);
  let val = 0;
  do {
    globalThis.crypto.getRandomValues(buf);
    val = buf[0];
  } while (val > limit);
  return val % maxExclusive;
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

/**
 * Cryptographically secure Fisher-Yates shuffle.
 */
export function shuffleDeck(cards?: Card[]): Card[] {
  const deck = cards ? cards.map((c) => ({ ...c })) : createDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck;
}

const RANK_TEXT: Record<Rank, string> = {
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

const SUIT_SYMBOL: Record<Suit, string> = {
  spades: '♠',
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
};

export function formatCard(card: Card): string {
  return `${SUIT_SYMBOL[card.suit]}${RANK_TEXT[card.rank]}`;
}

export function cardKey(card: Card): string {
  return `${card.rank}-${card.suit}`;
}
