import { act, renderHook } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { STARTING_BANK } from '../../definitions';
import { StoreName } from '../../enums';
import { defaultProfileState, profileReducer, walletOf } from '../../functions/profiles';
import { defaultBotAccount } from '../../functions/work';
import { ProfileState } from '../../types';
import { HOLDEM_LIMITS } from './types';
import { useHoldemTable } from './useHoldemTable';

afterEach(() => localStorage.clear());

function profilesWith(...opponents: string[]): ProfileState {
  return opponents.reduce((state, id) => profileReducer(state, { type: 'toggleOpponent', id }), defaultProfileState());
}

/** The table hook with a real profile store beside it, as in the app */
function renderTable(initial: ProfileState, isActive = true, strict = false) {
  return renderHook(({ active }: { active: boolean }) => {
    const [profiles, profileDispatch] = React.useReducer(profileReducer, initial);
    const table = useHoldemTable(profiles, profileDispatch, active);
    return { profiles, profileDispatch, ...table };
  }, { initialProps: { active: isActive }, wrapper: strict ? React.StrictMode : undefined });
}

const human = (profiles: ProfileState) => profiles.profiles.find((profile) => profile.id === profiles.selectedId)!;

/** Play the hand to its end: the human calls or checks, the computer players decide for themselves */
function playOut(result: ReturnType<typeof renderTable>['result']) {
  for (let step = 0; step < 200 && result.current.state.phase === 'playing'; step++) {
    const { state, dispatch } = result.current;
    const seat = state.seats.find((item) => item.key === state.toAct)!;
    act(() => {
      if (seat.isNPC) dispatch({ type: 'auto', seed: step + 1 });
      else dispatch({ type: 'move', key: seat.key, move: state.currentBet > seat.streetBet ? 'call' : 'check' });
    });
  }
}

describe('useHoldemTable', () => {
  it('leaves the table alone while another game is in play', () => {
    const { result } = renderTable(profilesWith('ogion'), false);
    expect(result.current.state.seats).toEqual([]);
    expect(localStorage.getItem(StoreName.HOLDEMSTORE)).toBeNull();
  });

  it('seats the players from their wallets when the game is opened', () => {
    const { result, rerender } = renderTable(profilesWith('ogion', 'shevek'), false);
    rerender({ active: true });
    expect(result.current.state.seats.map((seat) => [seat.key, seat.stack])).toEqual([
      [human(result.current.profiles).id, STARTING_BANK],
      ['ogion', STARTING_BANK],
      ['shevek', STARTING_BANK],
    ]);
    expect(JSON.parse(localStorage.getItem(StoreName.HOLDEMSTORE)!).seats).toHaveLength(3);
  });

  it('follows a change of players and of wallet between hands', () => {
    const { result } = renderTable(profilesWith('ogion'));
    act(() => result.current.profileDispatch({ type: 'toggleOpponent', id: 'haber' }));
    expect(result.current.state.seats.map((seat) => seat.key)).toContain('haber');
    const id = human(result.current.profiles).id;
    act(() => result.current.profileDispatch({ type: 'syncStats', banks: { [id]: 640 } }));
    expect(result.current.state.seats[0].stack).toBe(640);
  });

  it('takes the blinds from the wallet at once and settles every wallet when the hand ends', () => {
    const { result } = renderTable(profilesWith('ogion'), true, true);
    const id = human(result.current.profiles).id;
    act(() => result.current.dispatch({ type: 'deal', seed: 11 }));
    expect(result.current.state.phase).toBe('playing');
    const seat = result.current.state.seats[0];
    expect(seat.stack).toBeLessThan(STARTING_BANK);
    expect(walletOf(human(result.current.profiles))).toBe(seat.stack);

    playOut(result);
    const { state, profiles } = result.current;
    expect(state.phase).toBe('complete');
    expect(state.isWalletSettled).toBe(true);
    const ogion = profiles.profiles.find((profile) => profile.id === 'ogion')!;
    expect(walletOf(human(profiles))).toBe(state.seats[0].stack);
    expect(ogion.bank).toBe(state.seats[1].stack);
    // no chip is made or lost between the table and the wallets
    expect(walletOf(human(profiles)) + ogion.bank!).toBe(2 * STARTING_BANK);
    expect(ogion.balanceHistory!.at(-1)).toBe(ogion.bank);
    expect(profiles.profiles.find((profile) => profile.id === id)!.bank).toBe(state.seats[0].stack);
  });

  it('settles the first hand of a table that was cleared', () => {
    const { result } = renderTable(profilesWith('ogion'));
    act(() => result.current.dispatch({ type: 'deal', seed: 5 }));
    playOut(result);
    expect(result.current.state.isWalletSettled).toBe(true);

    act(() => result.current.dispatch({ type: 'reset' }));
    expect(result.current.state.handNumber).toBe(0);
    act(() => result.current.dispatch({ type: 'deal', seed: 6 }));
    expect(result.current.state.handNumber).toBe(1);
    playOut(result);
    expect(result.current.state.isWalletSettled).toBe(true);
    expect(walletOf(human(result.current.profiles))).toBe(result.current.state.seats[0].stack);
  });

  it('sends a character who arrives without a big blind to work, with one note', () => {
    const base = profilesWith('ogion', 'haber');
    const short = profileReducer(base, { type: 'syncStats', botAccounts: { ogion: defaultBotAccount(HOLDEM_LIMITS.bigBlind - 1) } });
    const { result } = renderTable(short, true, true);
    const ogion = result.current.state.seats.find((seat) => seat.key === 'ogion')!;
    expect(ogion.away).toBeTruthy();
    expect(result.current.state.log.filter((entry) => /Ogion left to work/.test(entry.text))).toHaveLength(1);
    expect(result.current.profiles.profiles.find((profile) => profile.id === 'ogion')!.work?.status).toBe('working');
  });

  it('restores a saved table', () => {
    const first = renderTable(profilesWith('ogion'));
    act(() => first.result.current.dispatch({ type: 'deal', seed: 3 }));
    const saved = first.result.current.state;
    first.unmount();
    const second = renderTable(first.result.current.profiles, false);
    expect(second.result.current.state.handNumber).toBe(saved.handNumber);
    expect(second.result.current.state.seats.map((seat) => seat.hole)).toEqual(saved.seats.map((seat) => seat.hole));
  });
});
