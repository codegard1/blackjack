import { describe, expect, it } from 'vitest';
import { STARTING_BANK } from '../../definitions';
import { defaultProfileState, profileReducer } from '../../functions/profiles';
import { defaultBotAccount } from '../../functions/work';
import { ProfileState } from '../../types';
import { applyMove, createHoldemState, seatPlayers } from './engine';
import { dealRigged } from './testHelpers';
import { HOLDEM_LIMITS } from './types';
import { holdemSeatInputs, seatInputsKey, sendShortStacksToWork, settleHoldemWallets } from './wallet';

/** The default profiles with the given characters chosen as opponents */
function profilesWith(...opponents: string[]): ProfileState {
  return opponents.reduce((state, id) => profileReducer(state, { type: 'toggleOpponent', id }), defaultProfileState());
}

const humanOf = (state: ProfileState) => state.profiles.find((profile) => profile.id === state.selectedId)!;

describe('holdemSeatInputs', () => {
  it('seats the selected human and the chosen characters with their wallets, and not the dealer', () => {
    const profiles = profilesWith('ogion', 'haber');
    const seats = holdemSeatInputs(profiles);
    expect(seats.map((seat) => seat.key)).toEqual([humanOf(profiles).id, 'ogion', 'haber']);
    expect(seats.map((seat) => seat.isNPC)).toEqual([false, true, true]);
    expect(seats.every((seat) => seat.stack === STARTING_BANK && seat.away === undefined)).toBe(true);
  });

  it('brings the human wallet won or lost at another game', () => {
    const base = profilesWith('ogion');
    const profiles = profileReducer(base, { type: 'syncStats', banks: { [humanOf(base).id]: 1375 } });
    expect(holdemSeatInputs(profiles)[0].stack).toBe(1375);
  });

  it('marks a character who is away with what they are doing', () => {
    const base = profilesWith('ogion', 'shevek');
    const profiles = profileReducer(base, {
      type: 'syncStats',
      botAccounts: {
        ogion: { ...defaultBotAccount(5), work: { status: 'working', taskId: 'herding-goats', daysWorked: 0 } },
        shevek: { ...defaultBotAccount(400), work: { status: 'ready', taskId: 'herding-goats', daysWorked: 1 } },
      },
    });
    const [, ogion, shevek] = holdemSeatInputs(profiles);
    expect(ogion.away).toBe('herding goats');
    expect(ogion.stack).toBe(5);
    expect(shevek.away).toBe('ready to return');
  });

  it('gives a key that changes with any seat', () => {
    const seats = holdemSeatInputs(profilesWith('ogion'));
    const key = seatInputsKey(seats);
    expect(seatInputsKey(holdemSeatInputs(profilesWith('ogion')))).toBe(key);
    expect(seatInputsKey([{ ...seats[0], stack: 990 }, seats[1]])).not.toBe(key);
    expect(seatInputsKey([seats[0], { ...seats[1], away: 'dishes' }])).not.toBe(key);
  });
});

describe('settleHoldemWallets', () => {
  /** A finished heads-up hand between the human and Ogion, who folds to a raise */
  function playedHand(profiles: ProfileState, ogionStack = STARTING_BANK) {
    const hero = humanOf(profiles).id;
    const seated = seatPlayers(createHoldemState(), holdemSeatInputs(profiles).map((seat) => (
      seat.key === 'ogion' ? { ...seat, stack: ogionStack } : seat
    )));
    // the human has the button, posts the small blind and acts first
    let state = dealRigged(seated, hero, { [hero]: 'As Ah', ogion: '7c 2d' });
    state = applyMove(state, hero, 'raise');
    state = applyMove(state, 'ogion', 'fold');
    return { state, hero };
  }

  it('takes every stack home and records the character balance', () => {
    const profiles = profilesWith('ogion');
    const { state, hero } = playedHand(profiles);
    expect(state.phase).toBe('complete');
    const settlement = settleHoldemWallets(state, profiles);
    expect(settlement.banks).toEqual({ [hero]: STARTING_BANK + HOLDEM_LIMITS.bigBlind });
    expect(settlement.botAccounts.ogion.bank).toBe(STARTING_BANK - HOLDEM_LIMITS.bigBlind);
    expect(settlement.botAccounts.ogion.balanceHistory.at(-1)).toBe(STARTING_BANK - HOLDEM_LIMITS.bigBlind);
    expect(settlement.botAccounts.ogion.work).toBeUndefined();
    expect(settlement.notes).toEqual([]);
  });

  it('sends a character left without a big blind to work', () => {
    const profiles = profilesWith('ogion');
    const { state } = playedHand(profiles, HOLDEM_LIMITS.bigBlind + 5);
    const settlement = settleHoldemWallets(state, profiles);
    expect(settlement.botAccounts.ogion.bank).toBe(5);
    expect(settlement.botAccounts.ogion.work).toMatchObject({ status: 'working', daysWorked: 0 });
    expect(settlement.notes).toHaveLength(1);
    expect(settlement.notes[0]).toMatch(/^Ogion left to work: /);
  });

  it('passes a day for a character who is away, whether or not they are at this table', () => {
    const base = profilesWith('ogion');
    const profiles = profileReducer(base, {
      type: 'syncStats',
      botAccounts: { haber: { ...defaultBotAccount(0), work: { status: 'working', taskId: 'herding-goats', daysWorked: 0 } } },
    });
    const { state } = playedHand(profiles);
    const settlement = settleHoldemWallets(state, profiles);
    const haber = settlement.botAccounts.haber;
    expect(haber).toBeDefined();
    // a day of work either moves the task on or pays it
    expect(haber.bank > 0 || haber.work?.daysWorked === 1).toBe(true);
    // a character who neither played nor was away is left alone
    expect(settlement.botAccounts.shevek).toBeUndefined();
  });
});

describe('sendShortStacksToWork', () => {
  it('changes nothing when every chosen character can cover the big blind', () => {
    const settlement = sendShortStacksToWork(profilesWith('ogion', 'haber'), HOLDEM_LIMITS);
    expect(settlement).toEqual({ banks: {}, botAccounts: {}, notes: [] });
  });

  it('sends a chosen character who arrives short to work, and leaves the others', () => {
    const base = profilesWith('ogion', 'haber');
    const profiles = profileReducer(base, {
      type: 'syncStats',
      botAccounts: { ogion: defaultBotAccount(10), shevek: defaultBotAccount(0) },
    });
    const settlement = sendShortStacksToWork(profiles, HOLDEM_LIMITS);
    expect(Object.keys(settlement.botAccounts)).toEqual(['ogion']);
    expect(settlement.botAccounts.ogion.work?.status).toBe('working');
    expect(settlement.notes[0]).toMatch(/^Ogion left to work: /);
    // once away, they are not sent again
    const after = profileReducer(profiles, { type: 'syncStats', botAccounts: settlement.botAccounts });
    expect(sendShortStacksToWork(after, HOLDEM_LIMITS).botAccounts).toEqual({});
  });
});
