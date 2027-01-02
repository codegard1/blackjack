import { buildCardKeys } from '../../functions/cards';
import { seededRandom } from '../../functions/random';
import { createHoldemState, dealHand, seatPlayers } from './engine';
import { HoldemState } from './types';

/** Card keys from shorthand such as "As Kd 10h 2c" */
export function cards(text: string): string[] {
  const suits: Record<string, string> = { c: 'Club', d: 'Diamond', h: 'Heart', s: 'Spade' };
  const ranks: Record<string, number> = { J: 11, Q: 12, K: 13, A: 14 };
  return text.trim().split(/\s+/).filter(Boolean).map((item) => {
    const rank = item.slice(0, -1);
    return `${suits[item.slice(-1)]}_${ranks[rank] ?? Number(rank)}`;
  });
}

/** A table with the given stacks, in seating order; the seat named "hero" is the human */
export function tableOf(stacks: Record<string, number>): HoldemState {
  return seatPlayers(createHoldemState(), Object.entries(stacks).map(([key, stack]) => ({
    key,
    title: key,
    isNPC: key !== 'hero',
    stack,
  })));
}

/**
 * Deal a hand with the button on `button`, then swap in known cards: the hole cards named
 * for each seat and the board still to come. Seats not named get cards nobody else holds.
 */
export function dealRigged(
  state: HoldemState,
  button: string,
  holes: Record<string, string> = {},
  board = '',
): HoldemState {
  // the button moves on one seat at the deal, so start it one seat back
  const keys = state.seats.map((seat) => seat.key);
  const previous = keys[(keys.indexOf(button) + keys.length - 1) % keys.length];
  const dealt = dealHand({ ...state, buttonKey: previous }, seededRandom(7));
  const named = [...Object.values(holes).flatMap(cards), ...cards(board)];
  const rest = buildCardKeys(1).filter((key) => !named.includes(key));
  const seats = dealt.seats.map((seat) => {
    if (!seat.isDealtIn) return seat;
    return { ...seat, hole: holes[seat.key] ? cards(holes[seat.key]) : rest.splice(0, 2) };
  });
  return { ...dealt, seats, deck: [...cards(board), ...rest] };
}

/** Every chip at the table: the stacks, and what is in the pot while a hand is in play */
export function chipsInPlay(state: HoldemState): number {
  return state.seats.reduce((sum, seat) => sum + seat.stack + (state.phase === 'playing' ? seat.handBet : 0), 0);
}
