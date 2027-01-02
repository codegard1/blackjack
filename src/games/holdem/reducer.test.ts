import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreName } from '../../enums';
import { createHoldemState } from './engine';
import { isHoldemState, loadHoldemState, saveHoldemState } from './persistence';
import { holdemReducer, stampHoldemAction } from './reducer';
import { tableOf } from './testHelpers';
import { HOLDEM_STATE_VERSION, HoldemState } from './types';

const seats = [
  { key: 'hero', title: 'Chris', isNPC: false, stack: 1000 },
  { key: 'ogion', title: 'Ogion', isNPC: true, stack: 1000 },
];

/** Deal a hand and play it to the end: the human calls or checks, the computer plays itself */
function playOut(state: HoldemState, seed: number): HoldemState {
  let next = holdemReducer(state, { type: 'deal', seed, now: 1 });
  for (let step = 0; next.phase === 'playing' && step < 100; step++) {
    const seat = next.seats.find((item) => item.key === next.toAct);
    next = seat?.isNPC
      ? holdemReducer(next, { type: 'auto', seed: seed + step, now: 2 + step })
      : holdemReducer(next, { type: 'move', key: 'hero', move: seat && seat.streetBet < next.currentBet ? 'call' : 'check', now: 2 + step });
  }
  return next;
}

describe('holdemReducer', () => {
  it('seats players, deals and stamps the time', () => {
    const seated = holdemReducer(createHoldemState(), { type: 'sit', seats, now: 5 });
    expect(seated.seats).toHaveLength(2);
    expect(seated.updatedAt).toBe(5);
    // nothing changed: the same state comes back
    expect(holdemReducer(seated, { type: 'sit', seats, now: 9 })).toBe(seated);
    const dealt = holdemReducer(seated, { type: 'deal', seed: 3, now: 10 });
    expect(dealt).toMatchObject({ phase: 'playing', handNumber: 1, updatedAt: 10 });
    // the same seed deals the same hand
    expect(holdemReducer(seated, { type: 'deal', seed: 3, now: 10 })).toEqual(dealt);
    expect(holdemReducer(seated, { type: 'deal', seed: 4, now: 10 }).seats[0].hole).not.toEqual(dealt.seats[0].hole);
  });

  it('plays the computer seat on auto, and only on its turn', () => {
    const seated = holdemReducer(createHoldemState(), { type: 'sit', seats });
    expect(holdemReducer(seated, { type: 'auto', seed: 1 })).toBe(seated);
    let state = holdemReducer({ ...seated, buttonKey: 'hero' }, { type: 'deal', seed: 1 });
    // the button moved to ogion, who is the small blind and first to act
    expect(state.toAct).toBe('ogion');
    const played = holdemReducer(state, { type: 'auto', seed: 2, now: 50 });
    expect(played).not.toBe(state);
    expect(played.updatedAt).toBe(50);
    state = { ...seated, buttonKey: 'ogion' };
    state = holdemReducer(state, { type: 'deal', seed: 1 });
    expect(state.toAct).toBe('hero');
    expect(holdemReducer(state, { type: 'auto', seed: 2 })).toBe(state);
    expect(holdemReducer(state, { type: 'move', key: 'ogion', move: 'call' })).toBe(state);
    expect(holdemReducer(state, { type: 'move', key: 'hero', move: 'call' }).toAct).toBe('ogion');
  });

  it('marks a finished hand settled once, adding the notes to the history', () => {
    const seated = holdemReducer(createHoldemState(), { type: 'sit', seats });
    // nothing to settle before a hand is over
    expect(holdemReducer(seated, { type: 'settled' })).toBe(seated);
    const done = playOut(seated, 12);
    expect(done).toMatchObject({ phase: 'complete', isWalletSettled: false });
    const settled = holdemReducer(done, { type: 'settled', notes: ['Ogion left to work: smashing rocks'], now: 99 });
    expect(settled.isWalletSettled).toBe(true);
    expect(settled.log[settled.log.length - 1].text).toBe('Ogion left to work: smashing rocks');
    expect(holdemReducer(settled, { type: 'settled', notes: ['again'] })).toBe(settled);
    expect(holdemReducer(done, { type: 'settled' }).isWalletSettled).toBe(true);
  });

  it('restores a saved table, resets, and ignores what it does not know', () => {
    const seated = holdemReducer(createHoldemState(), { type: 'sit', seats });
    const done = playOut(seated, 7);
    expect(holdemReducer(createHoldemState(), { type: 'restore', state: done })).toBe(done);
    expect(holdemReducer(done, { type: 'reset' })).toEqual(createHoldemState());
    expect(holdemReducer(done, { type: 'unknown' } as never)).toBe(done);
  });

  it('stamps actions with the time and, where chance is involved, a seed', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    expect(stampHoldemAction({ type: 'deal' })).toEqual({ type: 'deal', now: 1234, seed: 0x80000000 });
    expect(stampHoldemAction({ type: 'auto', seed: 7, now: 1 })).toEqual({ type: 'auto', seed: 7, now: 1 });
    expect(stampHoldemAction({ type: 'move', key: 'hero', move: 'call' })).toEqual({ type: 'move', key: 'hero', move: 'call', now: 1234 });
    expect(stampHoldemAction({ type: 'reset' })).toEqual({ type: 'reset' });
    vi.restoreAllMocks();
  });
});

describe('saving the table', () => {
  afterEach(() => vi.restoreAllMocks());

  it('round-trips a hand in play and a finished one', () => {
    const seated = holdemReducer(createHoldemState(), { type: 'sit', seats: [...seats, { key: 'haber', title: 'Haber', isNPC: true, stack: 500, away: 'herding goats' }] });
    const dealt = holdemReducer(seated, { type: 'deal', seed: 5, now: 1 });
    saveHoldemState(dealt);
    expect(loadHoldemState()).toEqual(dealt);
    const done = playOut(seated, 5);
    saveHoldemState(done);
    expect(loadHoldemState()).toEqual(done);
  });

  it('starts an empty table when there is no save or it cannot be read', () => {
    expect(loadHoldemState()).toEqual(createHoldemState());
    localStorage.setItem(StoreName.HOLDEMSTORE, '{not json');
    expect(loadHoldemState()).toEqual(createHoldemState());
    localStorage.setItem(StoreName.HOLDEMSTORE, JSON.stringify({ ...createHoldemState(), version: HOLDEM_STATE_VERSION + 1 }));
    expect(loadHoldemState()).toEqual(createHoldemState());
  });

  it('survives storage that refuses to save', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(() => saveHoldemState(createHoldemState())).not.toThrow();
  });

  it('rejects a table that is not whole', () => {
    const dealt = holdemReducer(tableOf({ hero: 1000, ogion: 1000 }), { type: 'deal', seed: 5 });
    expect(isHoldemState(dealt)).toBe(true);
    expect(isHoldemState(null)).toBe(false);
    expect(isHoldemState([])).toBe(false);
    const broken: unknown[] = [
      { ...dealt, phase: 'paused' },
      { ...dealt, street: 'fourth' },
      { ...dealt, handNumber: -1 },
      { ...dealt, seats: 'none' },
      { ...dealt, seats: [{ ...dealt.seats[0], stack: -5 }, dealt.seats[1]] },
      { ...dealt, seats: [{ ...dealt.seats[0], hole: ['Joker_1', 'Spade_2'] }, dealt.seats[1]] },
      { ...dealt, seats: [{ ...dealt.seats[0], result: { won: 'lots' } }, dealt.seats[1]] },
      { ...dealt, seats: [dealt.seats[0], { ...dealt.seats[1], key: dealt.seats[0].key }] },
      { ...dealt, seats: [null, dealt.seats[1]] },
      { ...dealt, buttonKey: 5 },
      { ...dealt, board: [dealt.seats[0].hole[0]] },
      { ...dealt, deck: [...dealt.deck, 'Spade_15'] },
      { ...dealt, toAct: 'nobody' },
      { ...dealt, toAct: undefined },
      { ...dealt, pots: [{ amount: 10, eligible: ['hero'], winners: [5] }] },
      { ...dealt, pots: [null] },
      { ...dealt, log: [{ id: 1, hand: 1 }] },
      { ...dealt, limits: { ...dealt.limits, bigBlind: 0 } },
      { ...dealt, limits: undefined },
      { ...dealt, updatedAt: 'now' },
      { ...dealt, isShowdown: 'yes' },
      { ...dealt, summary: [1] },
    ];
    for (const value of broken) expect(isHoldemState(value), JSON.stringify(value).slice(0, 80)).toBe(false);
    // a seat to act that has folded cannot be resumed
    const folded = { ...dealt, seats: dealt.seats.map((seat) => (seat.key === dealt.toAct ? { ...seat, hasFolded: true } : seat)) };
    expect(isHoldemState(folded)).toBe(false);
  });
});
