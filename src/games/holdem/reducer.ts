import { seededRandom } from '../../functions/random';
import { PlayerKey } from '../../types';
import { decideHoldemMove } from './bots';
import { addNotes, applyMove, createHoldemState, dealHand, seatPlayers } from './engine';
import { HoldemMove, HoldemSeatInput, HoldemState } from './types';

/**
 * Actions for the Hold'em table. Like the blackjack reducer, anything random comes from
 * the action's `seed` and the time from its `now`, so the same action on the same state
 * always gives the same result.
 */
export type HoldemAction =
  /** set who sits at the table and their stacks; ignored while a hand is in play */
  | { type: 'sit'; seats: HoldemSeatInput[]; now?: number }
  /** deal the next hand */
  | { type: 'deal'; seed?: number; now?: number }
  /** play a move for the seat whose turn it is */
  | { type: 'move'; key: PlayerKey; move: HoldemMove; now?: number }
  /** have the computer player whose turn it is decide and play */
  | { type: 'auto'; seed?: number; now?: number }
  /** the finished hand's results have reached the players' wallets; `notes` go in the history */
  | { type: 'settled'; notes?: string[]; now?: number }
  /** add lines to the hand history, unless the history already ends with them */
  | { type: 'note'; notes: string[]; now?: number }
  /** replace the table with a saved one */
  | { type: 'restore'; state: HoldemState }
  /** clear the table */
  | { type: 'reset' };

/** Give an action its time and a random seed, unless it has them; done where actions are dispatched */
export function stampHoldemAction<Action extends HoldemAction>(action: Action): Action {
  if (action.type === 'restore' || action.type === 'reset') return action;
  return {
    ...action,
    now: action.now ?? Date.now(),
    ...(action.type === 'deal' || action.type === 'auto'
      ? { seed: action.seed ?? Math.floor(Math.random() * 0x100000000) }
      : {}),
  };
}

function applyHoldemAction(state: HoldemState, action: HoldemAction): HoldemState {
  switch (action.type) {
    case 'sit':
      return seatPlayers(state, action.seats);

    case 'deal':
      return dealHand(state, seededRandom(action.seed ?? 0));

    case 'move':
      return applyMove(state, action.key, action.move);

    case 'auto': {
      const seat = state.seats.find((item) => item.key === state.toAct);
      if (state.phase !== 'playing' || !seat?.isNPC) return state;
      const move = decideHoldemMove(state, seat.key, seededRandom(action.seed ?? 0));
      return move ? applyMove(state, seat.key, move) : state;
    }

    case 'settled': {
      if (state.phase !== 'complete' || state.isWalletSettled) return state;
      return { ...addNotes(state, action.notes ?? []), isWalletSettled: true };
    }

    case 'note': {
      if (action.notes.length === 0) return state;
      const tail = state.log.slice(-action.notes.length).map((entry) => entry.text);
      const isRepeat = tail.length === action.notes.length && tail.every((text, index) => text === action.notes[index]);
      return isRepeat ? state : addNotes(state, action.notes);
    }

    case 'restore':
      return action.state;

    case 'reset':
      return createHoldemState(state.limits);

    default:
      return state;
  }
}

/**
 * The Hold'em table's reducer. An action that changes nothing returns the same state.
 * @param state - Current table
 * @param action - What happened
 * @returns The next table
 */
export function holdemReducer(state: HoldemState, action: HoldemAction): HoldemState {
  const next = applyHoldemAction(state, action);
  if (next === state || action.type === 'restore' || action.type === 'reset') return next;
  return { ...next, updatedAt: action.now ?? state.updatedAt };
}
