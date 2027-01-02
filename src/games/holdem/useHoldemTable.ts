import React from 'react';
import { walletOf } from '../../functions/profiles';
import { IProfileAction } from '../../interfaces';
import { ProfileState } from '../../types';
import { HoldemTableValue } from './HoldemContext';
import { loadHoldemState, saveHoldemState } from './persistence';
import { HoldemAction, holdemReducer, stampHoldemAction } from './reducer';
import { holdemSeatInputs, sendShortStacksToWork, settleHoldemWallets } from './wallet';

/**
 * The Hold'em table: its state, saved to this browser on every change, and the link
 * between the table and the players' wallets. While the table is the game in play:
 *
 * - during a hand, what the human puts in the pot leaves their wallet at once, so a hand
 *   that is abandoned is not refunded;
 * - when a hand ends, every seat's stack goes back to its wallet, a character left without
 *   a big blind goes to work, and a day passes for the characters already away;
 * - between hands the wallets say what each seat has, so a change of players, a new stake
 *   or money won at another game shows at once.
 *
 * While another game is in play the table is left alone.
 * @param profiles - The player profiles, which hold the wallets
 * @param profileDispatch - Dispatch for the profile store
 * @param isActive - Whether Hold'em is the game in play
 * @returns The table and its dispatch
 */
export function useHoldemTable(
  profiles: ProfileState,
  profileDispatch: React.Dispatch<IProfileAction>,
  isActive: boolean,
): HoldemTableValue {
  const [state, rawDispatch] = React.useReducer(holdemReducer, undefined, loadHoldemState);
  // every action is given its time and a random seed here, so the reducer needs neither the clock nor Math.random
  const dispatch = React.useCallback((action: HoldemAction) => rawDispatch(stampHoldemAction(action)), []);

  const hasMounted = React.useRef(false);
  React.useEffect(() => {
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }
    saveHoldemState(state);
  }, [state]);

  // a hand is settled once, even when effects run twice
  const settledHand = React.useRef<number | undefined>(undefined);
  React.useEffect(() => {
    // a table that is cleared counts its hands from one again, so the mark goes with the hand
    if (state.phase !== 'complete') settledHand.current = undefined;
    if (!isActive) return;

    if (state.phase === 'playing') {
      const seat = state.seats.find((item) => !item.isNPC && item.isDealtIn);
      const profile = seat ? profiles.profiles.find((item) => item.id === seat.key) : undefined;
      if (seat && profile && walletOf(profile) !== seat.stack) {
        profileDispatch({ type: 'syncStats', banks: { [seat.key]: seat.stack } });
      }
      return;
    }

    if (state.phase === 'complete' && !state.isWalletSettled) {
      if (settledHand.current === state.handNumber) return;
      settledHand.current = state.handNumber;
      const settlement = settleHoldemWallets(state, profiles);
      profileDispatch({ type: 'syncStats', banks: settlement.banks, botAccounts: settlement.botAccounts });
      dispatch({ type: 'settled', notes: settlement.notes });
      return;
    }

    const short = sendShortStacksToWork(profiles, state.limits);
    if (Object.keys(short.botAccounts).length > 0) {
      profileDispatch({ type: 'syncStats', botAccounts: short.botAccounts });
      dispatch({ type: 'note', notes: short.notes });
      return;
    }
    dispatch({ type: 'sit', seats: holdemSeatInputs(profiles) });
  }, [isActive, state, profiles, profileDispatch, dispatch]);

  return React.useMemo(() => ({ state, dispatch }), [state, dispatch]);
}
