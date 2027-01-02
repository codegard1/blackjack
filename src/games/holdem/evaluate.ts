import { CardTuple } from '../../enums';
import { PlayingCardKey } from '../../types';

/** Poker hand categories, weakest first; a hand's category is its index here */
export const HAND_CATEGORIES = [
  'High card',
  'Pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
] as const;

export type HandCategory = typeof HAND_CATEGORIES[number];

/** The best five-card hand that a set of cards makes */
export type HandRank = {
  /** comparable strength: the higher score wins, equal scores split */
  score: number;
  category: HandCategory;
  /** what a player would call it, e.g. "Pair of Kings" */
  name: string;
  /** the five cards that make the hand (fewer when fewer were given) */
  cards: PlayingCardKey[];
};

const SUIT_INDEX: Record<string, number> = { Club: 0, Diamond: 1, Heart: 2, Spade: 3 };

/** A card as one small integer: its rank (2 to 14) in the high bits and its suit (0 to 3) in the low two */
export function encodeCard(key: PlayingCardKey): number {
  const [suit, rank] = key.split('_');
  return (Number(rank) << 2) | (SUIT_INDEX[suit] ?? 0);
}

/** The rank of a card key, 2 to 14 (ace high) */
export function cardRank(key: PlayingCardKey): number {
  return Number(key.split('_')[1]);
}

/** The suit name of a card key */
export function cardSuit(key: PlayingCardKey): string {
  return key.split('_')[0];
}

// Scratch space for scoreEncoded, which runs many thousands of times when a computer player estimates its chances
const rankCounts = new Uint8Array(15);
const suitCounts = new Uint8Array(4);
const suitMasks = new Uint16Array(4);
const kickers: number[] = [0, 0, 0, 0, 0];

const BASE = 15;

function pack(category: number, a = 0, b = 0, c = 0, d = 0, e = 0): number {
  return ((((category * BASE + a) * BASE + b) * BASE + c) * BASE + d) * BASE + e;
}

/** The highest card of a five-card run in a set of ranks, or 0; the ace also plays low */
function straightHigh(mask: number): number {
  const withLowAce = mask | ((mask >> 14) & 1) << 1;
  for (let high = 14; high >= 5; high--) {
    const run = 0b11111 << (high - 4);
    if ((withLowAce & run) === run) return high;
  }
  return 0;
}

/** Fill `kickers` with the highest `count` ranks in `mask`, skipping up to two ranks */
function takeKickers(mask: number, count: number, skipA = 0, skipB = 0): void {
  let found = 0;
  for (let rank = 14; rank >= 2 && found < count; rank--) {
    if (rank !== skipA && rank !== skipB && (mask & (1 << rank)) !== 0) kickers[found++] = rank;
  }
  while (found < 5) kickers[found++] = 0;
}

/**
 * Score the best five-card poker hand in five to seven encoded cards (see `encodeCard`).
 * Fewer than five cards are scored on pairs and high cards alone.
 * @param cards - Encoded cards
 * @returns A number that compares hands: higher wins, equal ties
 */
export function scoreEncoded(cards: readonly number[]): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  let rankMask = 0;
  for (const card of cards) {
    const rank = card >> 2;
    const suit = card & 3;
    rankCounts[rank]++;
    suitCounts[suit]++;
    suitMasks[suit] |= 1 << rank;
    rankMask |= 1 << rank;
  }

  let flushSuit = -1;
  for (let suit = 0; suit < 4; suit++) {
    if (suitCounts[suit] >= 5) flushSuit = suit;
  }
  if (flushSuit >= 0) {
    const high = straightHigh(suitMasks[flushSuit]);
    if (high) return pack(8, high);
  }

  let quad = 0;
  let trips = 0;
  let secondTrips = 0;
  let pair = 0;
  let secondPair = 0;
  for (let rank = 14; rank >= 2; rank--) {
    const count = rankCounts[rank];
    if (count === 4) {
      if (!quad) quad = rank;
    } else if (count === 3) {
      if (!trips) trips = rank;
      else if (!secondTrips) secondTrips = rank;
    } else if (count === 2) {
      if (!pair) pair = rank;
      else if (!secondPair) secondPair = rank;
    }
  }

  if (quad) {
    takeKickers(rankMask, 1, quad);
    return pack(7, quad, kickers[0]);
  }
  if (trips && (secondTrips || pair)) return pack(6, trips, Math.max(secondTrips, pair));
  if (flushSuit >= 0) {
    takeKickers(suitMasks[flushSuit], 5);
    return pack(5, kickers[0], kickers[1], kickers[2], kickers[3], kickers[4]);
  }
  const high = straightHigh(rankMask);
  if (high) return pack(4, high);
  if (trips) {
    takeKickers(rankMask, 2, trips);
    return pack(3, trips, kickers[0], kickers[1]);
  }
  if (pair && secondPair) {
    takeKickers(rankMask, 1, pair, secondPair);
    return pack(2, pair, secondPair, kickers[0]);
  }
  if (pair) {
    takeKickers(rankMask, 3, pair);
    return pack(1, pair, kickers[0], kickers[1], kickers[2]);
  }
  takeKickers(rankMask, 5);
  return pack(0, kickers[0], kickers[1], kickers[2], kickers[3], kickers[4]);
}

/** Split a score back into its category and the five ranks that break ties, most significant first */
export function decodeScore(score: number): { category: number; ranks: number[] } {
  const ranks: number[] = [];
  let rest = score;
  for (let i = 0; i < 5; i++) {
    ranks.unshift(rest % BASE);
    rest = Math.floor(rest / BASE);
  }
  return { category: rest, ranks };
}

const rankName = (rank: number): string => CardTuple[rank] ?? String(rank);
const rankPlural = (rank: number): string => (rank === 6 ? 'Sixes' : `${rankName(rank)}s`);

/** What a player would call a scored hand, e.g. "Full house, Aces over Tens" */
export function describeScore(score: number): string {
  const { category, ranks } = decodeScore(score);
  const [a, b] = ranks;
  switch (category) {
    case 8: return a === 14 ? 'Royal flush' : `Straight flush, ${rankName(a)} high`;
    case 7: return `Four of a kind, ${rankPlural(a)}`;
    case 6: return `Full house, ${rankPlural(a)} over ${rankPlural(b)}`;
    case 5: return `Flush, ${rankName(a)} high`;
    case 4: return `Straight, ${rankName(a)} high`;
    case 3: return `Three of a kind, ${rankPlural(a)}`;
    case 2: return `Two pair, ${rankPlural(a)} and ${rankPlural(b)}`;
    case 1: return `Pair of ${rankPlural(a)}`;
    default: return `${rankName(a)} high`;
  }
}

/** Every way to choose five of `count` items, as index lists */
function fiveOf(count: number): number[][] {
  const combos: number[][] = [];
  for (let a = 0; a < count - 4; a++) {
    for (let b = a + 1; b < count - 3; b++) {
      for (let c = b + 1; c < count - 2; c++) {
        for (let d = c + 1; d < count - 1; d++) {
          for (let e = d + 1; e < count; e++) combos.push([a, b, c, d, e]);
        }
      }
    }
  }
  return combos;
}

/**
 * The best five-card poker hand in a set of cards: a player's two hole cards with
 * whatever is on the board.
 * @param keys - Two to seven card keys
 * @returns The hand's score, category, name and the cards that make it
 */
export function evaluateHand(keys: readonly PlayingCardKey[]): HandRank {
  const encoded = keys.map(encodeCard);
  const score = scoreEncoded(encoded);
  let cards = keys.slice();
  if (keys.length > 5) {
    // the five cards that make the hand: the first combination that scores as the whole set does
    const best = fiveOf(keys.length).find((combo) => scoreEncoded(combo.map((index) => encoded[index])) === score);
    if (best) cards = best.map((index) => keys[index]);
  }
  return {
    score,
    category: HAND_CATEGORIES[decodeScore(score).category],
    name: describeScore(score),
    cards,
  };
}

/** The best score any five of the given encoded cards make, by trying every combination; a check on `scoreEncoded` */
export function bruteForceScore(cards: readonly number[]): number {
  if (cards.length <= 5) return scoreEncoded(cards);
  let best = 0;
  for (const combo of fiveOf(cards.length)) {
    const score = scoreEncoded(combo.map((index) => cards[index]));
    if (score > best) best = score;
  }
  return best;
}
