import { describe, expect, it } from 'vitest';
import { STARTING_BANK } from '../definitions';
import {
  buyInFor,
  defaultProfileState,
  hasProfileProgress,
  mergeProfileStates,
  normalizeProfileState,
  profileReducer,
  seatsFor,
  selectedHuman,
  walletOf,
} from './profiles';
import { advanceAccountWork, defaultBotAccount, startAccountWork } from './work';
import { getCharacter } from '../characters';

const withWallet = (bank: number) => {
  const base = defaultProfileState();
  return profileReducer(base, { type: 'syncStats', banks: { [base.selectedId]: bank } });
};

describe('the shared wallet', () => {
  it('is the starting bank until a profile has played', () => {
    expect(walletOf(undefined)).toBe(STARTING_BANK);
    expect(walletOf({})).toBe(STARTING_BANK);
    expect(walletOf({ bank: 0 })).toBe(0);
    expect(walletOf({ bank: 1375 })).toBe(1375);
    expect(walletOf({ bank: -5 })).toBe(STARTING_BANK);
    expect(walletOf({ bank: Number.NaN })).toBe(STARTING_BANK);
  });

  it('buys in with the wallet, or a fresh stake when the wallet cannot cover the minimum', () => {
    expect(buyInFor({ bank: 640 }, 25)).toBe(640);
    expect(buyInFor({ bank: 25 }, 25)).toBe(25);
    expect(buyInFor({ bank: 24 }, 25)).toBe(STARTING_BANK);
    expect(buyInFor(undefined, 25)).toBe(STARTING_BANK);
  });

  it('is written by syncStats for a human and never for a character', () => {
    const base = defaultProfileState();
    const next = profileReducer(base, { type: 'syncStats', banks: { [base.selectedId]: 820, ogion: 1, dealer: 2 } });
    expect(selectedHuman(next).bank).toBe(820);
    expect(next.profiles.find((profile) => profile.id === 'ogion')!.bank).not.toBe(1);
    expect(next.profiles.find((profile) => profile.id === 'dealer')!.bank).not.toBe(2);
    // the same wallet again, or a value that is not money, changes nothing
    expect(profileReducer(next, { type: 'syncStats', banks: { [base.selectedId]: 820 } })).toBe(next);
    expect(selectedHuman(profileReducer(next, { type: 'syncStats', banks: { [base.selectedId]: -1 } })).bank).toBe(820);
  });

  it('seats the human at blackjack with their wallet, or a fresh stake when it is short', () => {
    expect(seatsFor(defaultProfileState())[0].bank).toBe(STARTING_BANK);
    expect(seatsFor(withWallet(430))[0].bank).toBe(430);
    expect(seatsFor(withWallet(10))[0].bank).toBe(STARTING_BANK);
    expect(seatsFor(withWallet(60), 100)[0].bank).toBe(STARTING_BANK);
  });

  it('counts as progress, survives a reload, and drops a value that is not money', () => {
    expect(hasProfileProgress(defaultProfileState())).toBe(false);
    expect(hasProfileProgress(withWallet(STARTING_BANK))).toBe(false);
    expect(hasProfileProgress(withWallet(990))).toBe(true);

    const state = withWallet(990);
    expect(selectedHuman(normalizeProfileState(JSON.parse(JSON.stringify(state)) as typeof state)).bank).toBe(990);
    const broken = { ...state, profiles: state.profiles.map((profile) => (profile.id === state.selectedId ? { ...profile, bank: -3 } : profile)) };
    expect(selectedHuman(normalizeProfileState(broken)).bank).toBeUndefined();
  });

  it('keeps the wallet saved on the server when both copies have one, and the local one otherwise', () => {
    const local = withWallet(700);
    expect(selectedHuman(mergeProfileStates(withWallet(900), local)).bank).toBe(900);
    expect(selectedHuman(mergeProfileStates(defaultProfileState(), local)).bank).toBe(700);
  });
});

describe('a character account away from any table', () => {
  const ogion = getCharacter('ogion')!;

  it('leaves to work on a task suited to the character', () => {
    const step = startAccountWork(ogion, defaultBotAccount(5));
    expect(step.account.work).toMatchObject({ status: 'working', daysWorked: 0 });
    expect(step.notes).toHaveLength(1);
    expect(step.notes[0].text).toMatch(/^left to work: /);
    // a task the player chose for them is the one they take
    const chosen = startAccountWork(ogion, { ...defaultBotAccount(5), taskOverride: 'herding-goats' });
    expect(chosen.account.work?.taskId).toBe('herding-goats');
  });

  it('works a day at a time, is paid at the end, and returns when allowed', () => {
    const atTable = defaultBotAccount(500);
    expect(advanceAccountWork(ogion, atTable)).toEqual({ account: atTable, notes: [] });

    // herding goats takes three days and pays $120
    let account = { ...defaultBotAccount(0), work: { status: 'working' as const, taskId: 'herding-goats' as const, daysWorked: 0 } };
    for (const day of [1, 2]) {
      const step = advanceAccountWork(ogion, account);
      expect(step.notes).toEqual([]);
      expect(step.account.work).toMatchObject({ status: 'working', daysWorked: day });
      account = step.account as typeof account;
    }
    const payday = advanceAccountWork(ogion, account);
    expect(payday.account.bank).toBe(120);
    expect(payday.account.balanceHistory.at(-1)).toBe(120);
    expect(payday.notes[0]).toMatchObject({ amount: 120 });

    // with enough to play, a character waits to be let back unless they may return on their own
    const ready = { ...defaultBotAccount(800), work: { status: 'ready' as const, taskId: 'herding-goats' as const, daysWorked: 3 } };
    expect(advanceAccountWork(ogion, ready)).toEqual({ account: ready, notes: [] });
    const back = advanceAccountWork(ogion, { ...ready, allowReturn: true });
    expect(back.account.work).toBeUndefined();
    expect(back.notes[0].text).toBe('returned to the table with $800');
  });
});
