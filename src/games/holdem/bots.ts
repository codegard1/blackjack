import { CharacterStats, getCharacter } from '../../characters';
import { buildCardKeys } from '../../functions/cards';
import { PlayerKey, PlayingCardKey } from '../../types';
import { holdemOptions, isLive, potTotal } from './engine';
import { cardRank, cardSuit, encodeCard, scoreEncoded } from './evaluate';
import { HoldemMove, HoldemState, Rng } from './types';

/** How a computer player with no character behind it plays: down the middle */
const DEFAULT_STATS: CharacterStats = { nerve: 5, aggression: 5, discipline: 5, tilt: 3 };

/** Hands sampled when a computer player estimates its chances */
export const EQUITY_SAMPLES = 160;

const ALL_CARDS = buildCardKeys(1).map(encodeCard);

/**
 * Score two hole cards before the flop with the Chen formula: points for the high card,
 * doubled for a pair, plus two when suited, less for a gap between the ranks, plus one
 * for low cards close enough to make a straight. Aces score 20; seven-two offsuit, -1.
 * @param hole - The two hole cards
 * @returns The score, from -1 to 20
 */
export function chenScore(hole: readonly PlayingCardKey[]): number {
  if (hole.length < 2) return 0;
  const high = Math.max(cardRank(hole[0]), cardRank(hole[1]));
  const low = Math.min(cardRank(hole[0]), cardRank(hole[1]));
  const points = (rank: number): number => (rank === 14 ? 10 : rank === 13 ? 8 : rank === 12 ? 7 : rank === 11 ? 6 : rank / 2);

  if (high === low) return Math.max(5, points(high) * 2);

  let score = points(high);
  if (cardSuit(hole[0]) === cardSuit(hole[1])) score += 2;
  const gap = high - low - 1;
  score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (gap <= 1 && high < 12) score += 1;
  return Math.ceil(score);
}

/**
 * Estimate a hand's share of the pot at showdown by dealing out the unseen cards many
 * times: the rest of the board, and two cards to each opponent. The seat's own cards and
 * the board are all it knows; nobody else's cards are looked at.
 * @param hole - The seat's hole cards
 * @param board - The community cards so far
 * @param opponents - Opponents still in the hand
 * @param rng - Random source for the deals
 * @param samples - How many deals to try
 * @returns The average share of the pot won, from 0 to 1
 */
export function estimateEquity(
  hole: readonly PlayingCardKey[],
  board: readonly PlayingCardKey[],
  opponents: number,
  rng: Rng,
  samples = EQUITY_SAMPLES,
): number {
  if (opponents <= 0 || samples <= 0) return 1;
  const mine = hole.map(encodeCard);
  const shown = board.map(encodeCard);
  const known = new Set([...mine, ...shown]);
  const unseen = ALL_CARDS.filter((card) => !known.has(card));
  const boardNeeded = 5 - shown.length;
  const drawCount = boardNeeded + opponents * 2;
  const myCards = [...mine, ...shown, ...Array<number>(boardNeeded).fill(0)];
  const theirCards = [0, 0, ...shown, ...Array<number>(boardNeeded).fill(0)];

  let total = 0;
  for (let sample = 0; sample < samples; sample++) {
    // shuffle just the cards this deal needs to the front
    for (let index = 0; index < drawCount; index++) {
      const pick = index + Math.floor(rng() * (unseen.length - index));
      const card = unseen[pick];
      unseen[pick] = unseen[index];
      unseen[index] = card;
    }
    for (let index = 0; index < boardNeeded; index++) {
      myCards[mine.length + shown.length + index] = unseen[index];
      theirCards[2 + shown.length + index] = unseen[index];
    }
    const myScore = scoreEncoded(myCards);
    let ties = 0;
    let isBeaten = false;
    for (let opponent = 0; opponent < opponents && !isBeaten; opponent++) {
      theirCards[0] = unseen[boardNeeded + opponent * 2];
      theirCards[1] = unseen[boardNeeded + opponent * 2 + 1];
      const score = scoreEncoded(theirCards);
      if (score > myScore) isBeaten = true;
      else if (score === myScore) ties++;
    }
    if (!isBeaten) total += 1 / (ties + 1);
  }
  return total / samples;
}

/**
 * Choose a computer player's move from what that seat can see: its own cards, the board,
 * the pot and the betting. The character's stats shape the choice. Nerve loosens the hands
 * it plays and the calls it makes; aggression makes it bet and raise rather than call;
 * discipline keeps it to the odds rather than a hunch; and tilt loosens all of it during a
 * losing streak. The move returned is always one the seat is allowed to make.
 * @param state - Current table
 * @param key - The seat to act
 * @param rng - Random source for hunches and for estimating the hand's chances
 * @param samples - Deals to try when estimating the hand's chances
 * @returns The move, or undefined when it is not that seat's turn
 */
export function decideHoldemMove(state: HoldemState, key: PlayerKey, rng: Rng, samples = EQUITY_SAMPLES): HoldemMove | undefined {
  const options = holdemOptions(state, key);
  const seat = state.seats.find((item) => item.key === key);
  if (!options || !seat) return undefined;

  const stats = getCharacter(key)?.stats ?? DEFAULT_STATS;
  const loose = stats.nerve / 10;
  const aggression = stats.aggression / 10;
  const discipline = stats.discipline / 10;
  const tilt = (stats.tilt / 10) * (Math.min(seat.lossStreak, 3) / 3);
  const hunch = rng() - 0.5;
  const raise: HoldemMove | undefined = options.canRaise ? options.raiseMove : undefined;

  const pot = potTotal(state);
  const potOdds = options.callAmount > 0 ? options.callAmount / (pot + options.callAmount) : 0;

  if (state.street === 'preflop') {
    // each raise already made asks for a better hand, more so from a disciplined player
    const raisesFaced = Math.max(0, state.betsThisStreet - 1);
    const score = chenScore(seat.hole) + hunch * 8 * (1 - discipline);
    const raiseAt = 14.5 - 6 * loose - 4 * aggression - 3 * tilt + raisesFaced * (1.5 + 2 * discipline);
    if (raise && score >= raiseAt) return raise;
    if (options.canCheck) return 'check';

    // having chosen to play the hand, nobody folds it for one more bet
    const isIn = seat.lastAction === 'Call' || seat.lastAction === 'Raise';
    if (isIn && options.callAmount <= state.limits.smallBet) return 'call';
    // a call that is cheap for the size of the pot, as from the blinds, needs less of a hand
    const discount = Math.min(4, Math.max(0, (0.34 - potOdds) * 12));
    const playAt = 8 - 6 * loose - 2 * tilt + raisesFaced * (1 + 2 * discipline) - discount;
    return score >= playAt ? 'call' : 'fold';
  }

  const opponents = state.seats.filter((other) => isLive(other) && other.key !== key).length;
  const equity = estimateEquity(seat.hole, state.board, opponents, rng, samples);
  // how far above an even share the hand stands: 0 is average, 1 cannot lose
  const fair = 1 / (opponents + 1);
  const strength = (equity - fair) / (1 - fair) + hunch * 0.5 * (1 - discipline) + 0.12 * tilt;
  const betAt = 0.38 - 0.3 * aggression;

  if (options.canCheck) {
    const bluff = 0.03 + 0.15 * aggression * (1 - discipline);
    return raise && (strength >= betAt || rng() < bluff) ? raise : 'check';
  }

  // a raise wants a clearly better hand than a bet does, and each raise already made wants more
  const raisesFaced = Math.max(0, state.betsThisStreet - 1);
  const raiseAt = betAt + 0.2 + 0.1 * discipline + 0.12 * raisesFaced * (0.5 + discipline);
  if (raise && strength >= raiseAt) return raise;

  // A call needs the price the pot offers and a margin on top: the estimate is against any
  // two cards, and a player who bets usually has better than that.
  const felt = equity + hunch * 0.3 * (1 - discipline) + 0.1 * loose * (1 - discipline) + 0.08 * tilt;
  const needed = potOdds + 0.1 + 0.08 * raisesFaced + 0.06 * (1 - loose) * discipline;
  return felt >= needed ? 'call' : 'fold';
}
