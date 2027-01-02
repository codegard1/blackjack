import { describe, expect, it } from 'vitest';
import { seededRandom } from '../../functions/random';
import {
  MAX_HOLDEM_LOG,
  addNotes,
  applyMove,
  betSize,
  buildPots,
  canDeal,
  createHoldemState,
  dealHand,
  holdemOptions,
  potTotal,
  seatPlayers,
  shortCardName,
} from './engine';
import { chipsInPlay, dealRigged, tableOf } from './testHelpers';
import { HoldemMove, HoldemSeat, HoldemState } from './types';

const seatOf = (state: HoldemState, key: string): HoldemSeat => state.seats.find((seat) => seat.key === key)!;

/** Play moves in order, each for the seat whose turn it is; fails if a move is refused */
function play(state: HoldemState, ...moves: HoldemMove[]): HoldemState {
  return moves.reduce((current, move) => {
    const next = applyMove(current, current.toAct ?? '', move);
    expect(next, `${current.toAct} could not ${move}`).not.toBe(current);
    return next;
  }, state);
}

describe('seating', () => {
  it('seats players and leaves the table alone when nothing differs', () => {
    const table = tableOf({ hero: 1000, ogion: 800 });
    expect(table.seats.map((seat) => [seat.key, seat.stack, seat.isNPC])).toEqual([['hero', 1000, false], ['ogion', 800, true]]);
    const inputs = table.seats.map(({ key, title, isNPC, stack }) => ({ key, title, isNPC, stack }));
    expect(seatPlayers(table, inputs)).toBe(table);
  });

  it('updates a stack, marks a seat away, and keeps a losing streak', () => {
    const table = tableOf({ hero: 1000, ogion: 800 });
    const streaky = { ...table, seats: table.seats.map((seat) => ({ ...seat, lossStreak: 2 })) };
    const next = seatPlayers(streaky, [
      { key: 'hero', title: 'hero', isNPC: false, stack: 500 },
      { key: 'ogion', title: 'ogion', isNPC: true, stack: 800, away: 'herding goats' },
    ]);
    expect(seatOf(next, 'hero')).toMatchObject({ stack: 500, lossStreak: 2 });
    expect(seatOf(next, 'ogion').away).toBe('herding goats');
    const back = seatPlayers(next, [
      { key: 'hero', title: 'hero', isNPC: false, stack: 500 },
      { key: 'ogion', title: 'ogion', isNPC: true, stack: 800 },
    ]);
    expect('away' in seatOf(back, 'ogion')).toBe(false);
  });

  it('does not change seats while a hand is in play', () => {
    const playing = dealHand(tableOf({ hero: 1000, ogion: 1000 }), seededRandom(1));
    expect(seatPlayers(playing, [])).toBe(playing);
  });

  it('needs two seats that can cover the big blind to deal', () => {
    expect(canDeal(tableOf({ hero: 1000 }))).toBe(false);
    expect(canDeal(tableOf({ hero: 1000, ogion: 19 }))).toBe(false);
    const away = seatPlayers(tableOf({ hero: 1000 }), [
      { key: 'hero', title: 'hero', isNPC: false, stack: 1000 },
      { key: 'ogion', title: 'ogion', isNPC: true, stack: 1000, away: 'smashing rocks' },
    ]);
    expect(canDeal(away)).toBe(false);
    expect(dealHand(away, seededRandom(1))).toBe(away);
    expect(canDeal(tableOf({ hero: 1000, ogion: 20 }))).toBe(true);
  });
});

describe('the deal', () => {
  it('moves the button, posts the blinds and deals two cards each', () => {
    const state = dealRigged(tableOf({ a: 1000, b: 1000, c: 1000 }), 'a');
    expect(state).toMatchObject({ phase: 'playing', handNumber: 1, street: 'preflop', buttonKey: 'a', smallBlindKey: 'b', bigBlindKey: 'c' });
    expect(seatOf(state, 'b')).toMatchObject({ stack: 990, streetBet: 10, lastAction: 'Small blind' });
    expect(seatOf(state, 'c')).toMatchObject({ stack: 980, streetBet: 20, lastAction: 'Big blind' });
    // three-handed, the button is first to act before the flop
    expect(state.toAct).toBe('a');
    expect(potTotal(state)).toBe(30);
    expect(state.currentBet).toBe(20);
    const dealt = [...state.deck, ...state.seats.flatMap((seat) => seat.hole)];
    expect(dealt).toHaveLength(52);
    expect(new Set(dealt).size).toBe(52);
    expect(state.seats.every((seat) => seat.hole.length === 2)).toBe(true);
  });

  it('draws the first button at random and moves it on each hand', () => {
    const table = tableOf({ a: 1000, b: 1000, c: 1000 });
    const first = dealHand(table, seededRandom(3));
    expect(['a', 'b', 'c']).toContain(first.buttonKey);
    const done = play(first, 'fold', 'fold');
    const second = dealHand(done, seededRandom(4));
    const keys = ['a', 'b', 'c'];
    expect(second.buttonKey).toBe(keys[(keys.indexOf(first.buttonKey ?? '') + 1) % 3]);
    expect(second.handNumber).toBe(2);
    // a hand in play cannot be dealt over
    expect(dealHand(second, seededRandom(5))).toBe(second);
  });

  it('skips seats that cannot play, and deals them no cards', () => {
    const table = seatPlayers(tableOf({ a: 1000 }), [
      { key: 'a', title: 'a', isNPC: false, stack: 1000 },
      { key: 'b', title: 'b', isNPC: true, stack: 5 },
      { key: 'c', title: 'c', isNPC: true, stack: 1000 },
      { key: 'd', title: 'd', isNPC: true, stack: 1000, away: 'weaving baskets' },
    ]);
    const state = dealRigged(table, 'a');
    expect(state.buttonKey).toBe('a');
    expect(seatOf(state, 'b')).toMatchObject({ isDealtIn: false, hole: [] });
    expect(seatOf(state, 'd')).toMatchObject({ isDealtIn: false, hole: [] });
    // heads-up between a and c: the button posts the small blind and acts first
    expect(state).toMatchObject({ smallBlindKey: 'a', bigBlindKey: 'c', toAct: 'a' });
  });

  it('heads-up, the big blind acts first after the flop', () => {
    const state = play(dealRigged(tableOf({ hero: 1000, ogion: 1000 }), 'hero'), 'call', 'check');
    expect(state.street).toBe('flop');
    expect(state.board).toHaveLength(3);
    expect(state.toAct).toBe('ogion');
  });
});

describe('betting', () => {
  it('gives the big blind the option, then deals the flop', () => {
    let state = play(dealRigged(tableOf({ a: 1000, b: 1000, c: 1000 }), 'a'), 'call', 'call');
    expect(state.street).toBe('preflop');
    expect(state.toAct).toBe('c');
    expect(holdemOptions(state, 'c')).toMatchObject({ canCheck: true, canFold: false, callAmount: 0, canRaise: true, raiseMove: 'raise', raiseTo: 40, raiseAmount: 20 });
    state = play(state, 'check');
    expect(state.street).toBe('flop');
    expect(state.currentBet).toBe(0);
    // after the flop the first seat left of the button acts first
    expect(state.toAct).toBe('b');
    expect(potTotal(state)).toBe(60);
  });

  it('uses the small bet early and the big bet on the turn and river', () => {
    let state = play(dealRigged(tableOf({ hero: 1000, ogion: 1000 }), 'hero'), 'call', 'check');
    expect(betSize(state)).toBe(20);
    expect(holdemOptions(state, 'ogion')).toMatchObject({ raiseMove: 'bet', raiseTo: 20 });
    state = play(state, 'bet', 'call');
    expect(state.street).toBe('turn');
    expect(betSize(state)).toBe(40);
    state = play(state, 'bet', 'raise');
    expect(seatOf(state, 'hero').streetBet).toBe(80);
    expect(holdemOptions(state, 'ogion')).toMatchObject({ callAmount: 40, raiseTo: 120 });
    state = play(state, 'call');
    expect(state.street).toBe('river');
    expect(state.board).toHaveLength(5);
  });

  it('caps a street at a bet and three raises', () => {
    let state = play(dealRigged(tableOf({ hero: 1000, ogion: 1000 }), 'hero'), 'raise', 'raise', 'raise');
    expect(state.betsThisStreet).toBe(4);
    expect(state.currentBet).toBe(80);
    expect(holdemOptions(state, 'ogion')).toMatchObject({ canRaise: false, callAmount: 20 });
    expect(applyMove(state, 'ogion', 'raise')).toBe(state);
    state = play(state, 'call');
    expect(state.street).toBe('flop');
    expect(potTotal(state)).toBe(160);
  });

  it('refuses moves out of turn and moves that are not allowed', () => {
    const state = dealRigged(tableOf({ a: 1000, b: 1000, c: 1000 }), 'a');
    expect(holdemOptions(state, 'b')).toBeUndefined();
    expect(applyMove(state, 'b', 'call')).toBe(state);
    expect(applyMove(state, 'nobody', 'call')).toBe(state);
    // facing the big blind: no check, and a raise is a raise, not a bet
    expect(applyMove(state, 'a', 'check')).toBe(state);
    expect(applyMove(state, 'a', 'bet')).toBe(state);
    expect(applyMove(state, 'a', 'shove' as HoldemMove)).toBe(state);
    const flop = play(state, 'call', 'call', 'check');
    // nothing to call: no fold and no call
    expect(applyMove(flop, 'b', 'fold')).toBe(flop);
    expect(applyMove(flop, 'b', 'call')).toBe(flop);
    expect(applyMove(flop, 'b', 'raise')).toBe(flop);
    const done = play(flop, 'bet', 'fold', 'fold');
    expect(done.phase).toBe('complete');
    expect(holdemOptions(done, 'b')).toBeUndefined();
    expect(applyMove(done, 'b', 'check')).toBe(done);
  });

  it('lets a seat check and then raise a bet behind it', () => {
    let state = play(dealRigged(tableOf({ a: 1000, b: 1000, c: 1000 }), 'a'), 'call', 'call', 'check');
    state = play(state, 'check', 'bet');
    expect(state.toAct).toBe('a');
    state = play(state, 'call');
    // b checked, then c bet: b may call or raise
    expect(holdemOptions(state, 'b')).toMatchObject({ canRaise: true, callAmount: 20, raiseTo: 40 });
    state = play(state, 'raise', 'call', 'call');
    expect(state.street).toBe('turn');
    expect(potTotal(state)).toBe(180);
  });
});

describe('ending a hand', () => {
  it('gives the pot to the last seat standing, without showing cards', () => {
    const state = play(dealRigged(tableOf({ a: 1000, b: 1000, c: 1000 }), 'a'), 'fold', 'fold');
    expect(state).toMatchObject({ phase: 'complete', isShowdown: false, isWalletSettled: false });
    expect(state.toAct).toBeUndefined();
    // the big blind takes the small blind; the half of its own blind nobody called comes back
    expect(seatOf(state, 'c')).toMatchObject({ stack: 1010, result: { won: 20, net: 10, isWinner: true } });
    expect(seatOf(state, 'b')).toMatchObject({ stack: 990, lossStreak: 1, result: { won: 0, net: -10, isWinner: false } });
    expect(seatOf(state, 'a')).toMatchObject({ stack: 1000, lossStreak: 0, result: { net: 0 } });
    expect(seatOf(state, 'c').result?.handName).toBeUndefined();
    expect(state.pots).toEqual([{ amount: 20, eligible: ['c'], winners: ['c'] }]);
    expect(state.log.map((entry) => entry.text)).toContain('$10 that nobody called goes back to c');
    expect(chipsInPlay(state)).toBe(3000);
  });

  it('awards the pot to the best hand at the showdown', () => {
    const dealt = dealRigged(tableOf({ hero: 1000, ogion: 1000 }), 'hero', { hero: 'Ks Kd', ogion: 'Qs Qd' }, '2c 7d 9h 3s Jc');
    const state = play(dealt, 'call', 'check', 'check', 'check', 'check', 'check', 'bet', 'call');
    expect(state).toMatchObject({ phase: 'complete', isShowdown: true, street: 'river' });
    expect(seatOf(state, 'hero')).toMatchObject({ stack: 1060, lossStreak: 0, result: { won: 120, net: 60, isWinner: true, handName: 'Pair of Kings' } });
    expect(seatOf(state, 'ogion')).toMatchObject({ stack: 940, lossStreak: 1, result: { won: 0, net: -60, isWinner: false, handName: 'Pair of Queens' } });
    expect(seatOf(state, 'hero').result?.best).toHaveLength(5);
    const log = state.log.map((entry) => entry.text);
    expect(log).toContain('River: J♣');
    expect(log).toContain('hero shows K♠ K♦: Pair of Kings');
    expect(log).toContain('hero wins the pot of $120 with Pair of Kings');
  });

  it('splits a tied pot, the odd chip going to the first winner left of the button', () => {
    // both play the board's straight; c folds its small blind, leaving an odd $10... made odd by a $5 stack
    const table = tableOf({ a: 1000, b: 1000, c: 25 });
    const dealt = dealRigged(table, 'a', { a: 'As 2d', b: 'Ah 2c', c: '7c 7d' }, '10c Jd Qh Ks 3s');
    // a raises, b calls, c calls all-in for 25
    const state = play(dealt, 'raise', 'call', 'call', 'check', 'check', 'check', 'check', 'check', 'check');
    expect(state.phase).toBe('complete');
    // main pot 75 split between a and b: 37 each and the odd chip to b, first left of the button
    expect(state.pots[0]).toEqual({ amount: 75, eligible: ['a', 'b', 'c'], winners: ['a', 'b'] });
    expect(state.pots[1]).toEqual({ amount: 30, eligible: ['a', 'b'], winners: ['a', 'b'] });
    expect(seatOf(state, 'b').result?.won).toBe(38 + 15);
    expect(seatOf(state, 'a').result?.won).toBe(37 + 15);
    expect(seatOf(state, 'c')).toMatchObject({ stack: 0, result: { won: 0, net: -25, isWinner: false } });
    expect(state.log.map((entry) => entry.text)).toContain('a and b split the main pot of $75 with Straight, Ace high');
    expect(chipsInPlay(state)).toBe(2025);
  });

  it('pays a short stack only from the main pot and the rest to the next best hand', () => {
    const table = tableOf({ short: 30, big: 1000, mid: 1000 });
    const dealt = dealRigged(table, 'short', { short: 'As Ad', big: 'Ks Kd', mid: 'Qs Qd' }, '2c 7d 9h 3s Jc');
    // short (button) raises to 30 all-in, a short raise; big and mid call, then bet on
    let state = play(dealt, 'raise');
    expect(seatOf(state, 'short')).toMatchObject({ isAllIn: true, streetBet: 30, lastAction: 'All-in' });
    // a short all-in raise is not a full raise: the count of bets stays, the amount to match rises
    expect(state).toMatchObject({ betsThisStreet: 1, currentBet: 30 });
    state = play(state, 'call', 'call');
    expect(state.street).toBe('flop');
    state = play(state, 'bet', 'call', 'check', 'check', 'check', 'check');
    expect(state.phase).toBe('complete');
    expect(state.pots).toEqual([
      { amount: 90, eligible: ['short', 'big', 'mid'], winners: ['short'] },
      { amount: 40, eligible: ['big', 'mid'], winners: ['big'] },
    ]);
    expect(seatOf(state, 'short')).toMatchObject({ stack: 90, result: { net: 60, isWinner: true } });
    expect(seatOf(state, 'big')).toMatchObject({ stack: 990, result: { won: 40, net: -10, isWinner: true } });
    expect(seatOf(state, 'mid')).toMatchObject({ stack: 950, result: { net: -50, isWinner: false } });
    const log = state.log.map((entry) => entry.text);
    expect(log).toContain('short wins the main pot of $90 with Pair of Aces');
    expect(log).toContain('big wins the side pot of $40 with Pair of Kings');
  });

  it('runs out the board when nobody is left to bet', () => {
    const table = tableOf({ hero: 40, ogion: 1000 });
    const dealt = dealRigged(table, 'hero', { hero: '2s 2d', ogion: 'As Kd' }, 'Ac 7d 9h 3s Jc');
    // hero raises all-in for 40; ogion's call ends the betting and the board runs out
    let state = play(dealt, 'raise');
    expect(holdemOptions(state, 'ogion')).toMatchObject({ canRaise: false, callAmount: 20 });
    state = play(state, 'call');
    expect(state).toMatchObject({ phase: 'complete', isShowdown: true, street: 'river' });
    expect(state.board).toHaveLength(5);
    expect(seatOf(state, 'ogion')).toMatchObject({ stack: 1040, result: { handName: 'Pair of Aces' } });
    expect(seatOf(state, 'hero')).toMatchObject({ stack: 0, isAllIn: true });
  });

  it('asks a lone seat for no more than the all-in it faces, and returns what is not matched', () => {
    const table = tableOf({ a: 1000, b: 50, c: 1000 });
    const dealt = dealRigged(table, 'a', { a: '7s 2d', b: 'As Ad', c: 'Ks Kd' }, '2c 7d 9h 3s Jc');
    // a calls, b raises to 40, c raises to 60, a folds, b calls all-in for 50: c has 10 uncalled
    const state = play(dealt, 'call', 'raise', 'raise', 'fold', 'call');
    expect(state.phase).toBe('complete');
    expect(state.log.map((entry) => entry.text)).toContain('$10 that nobody called goes back to c');
    expect(state.pots).toEqual([{ amount: 120, eligible: ['b', 'c'], winners: ['b'] }]);
    expect(seatOf(state, 'b').stack).toBe(120);
    expect(seatOf(state, 'c')).toMatchObject({ stack: 950, result: { net: -50 } });
    expect(chipsInPlay(state)).toBe(2050);
  });

  it('does not reopen the betting for a short all-in raise', () => {
    const table = tableOf({ a: 1000, b: 1000, c: 70 });
    const dealt = dealRigged(table, 'a');
    // a raises to 40, b calls, c re-raises to 60, a calls, b calls: flop with c holding 10
    let state = play(dealt, 'raise', 'call', 'raise', 'call', 'call');
    expect(state.street).toBe('flop');
    expect(seatOf(state, 'c').stack).toBe(10);
    // b bets 20, c goes all-in for 10 (a short call), a raises to 40, b calls
    state = play(state, 'bet');
    expect(holdemOptions(state, 'c')).toMatchObject({ callAmount: 10, isCallAllIn: true, canRaise: false });
    state = play(state, 'call', 'raise', 'call');
    expect(state.street).toBe('turn');
    // on the turn b checks and a bets all the way round; c is all-in and is not asked
    state = play(state, 'check', 'bet');
    expect(state.toAct).toBe('b');
    expect(chipsInPlay(state)).toBe(2070);
  });

  it('treats a short all-in bet as less than a full bet', () => {
    const table = tableOf({ a: 1000, b: 1000, c: 32 });
    // before the flop everyone puts in 20; c has 12 left
    let state = play(dealRigged(table, 'a'), 'call', 'call', 'check');
    // b checks, c bets its last 12, a may complete the bet to 20 and b, who only checked, may raise
    state = play(state, 'check', 'bet');
    expect(seatOf(state, 'c')).toMatchObject({ isAllIn: true, streetBet: 12 });
    expect(state).toMatchObject({ currentBet: 12, betsThisStreet: 0 });
    expect(holdemOptions(state, 'a')).toMatchObject({ callAmount: 12, canRaise: true, raiseMove: 'raise', raiseTo: 20 });
    state = play(state, 'call');
    // b has already acted on this street and the all-in was short, so b can only call or fold
    expect(holdemOptions(state, 'b')).toMatchObject({ callAmount: 12, canRaise: false });
    state = play(state, 'call');
    expect(state.street).toBe('turn');
  });
});

describe('pots and history', () => {
  it('builds no pot from a hand with no chips in it', () => {
    expect(buildPots(tableOf({ a: 1000, b: 1000 }).seats)).toEqual([]);
  });

  it('keeps chips a folded seat put in above every live seat in the last pot', () => {
    const seats = dealRigged(tableOf({ a: 1000, b: 1000 }), 'a').seats.map((seat) => (
      seat.key === 'a' ? { ...seat, handBet: 50, hasFolded: true } : { ...seat, handBet: 20 }
    ));
    expect(buildPots(seats)).toEqual([{ amount: 70, eligible: ['b'] }]);
  });

  it('names cards, adds notes and caps the history', () => {
    expect(shortCardName('Heart_10')).toBe('10♥');
    expect(shortCardName('Spade_14')).toBe('A♠');
    let state = addNotes(createHoldemState(), ['one', 'two']);
    expect(state.log.map((entry) => [entry.id, entry.hand, entry.text])).toEqual([[1, 0, 'one'], [2, 0, 'two']]);
    state = addNotes(state, Array.from({ length: MAX_HOLDEM_LOG + 20 }, (_, index) => `note ${index}`));
    expect(state.log).toHaveLength(MAX_HOLDEM_LOG);
    expect(state.log[state.log.length - 1].text).toBe(`note ${MAX_HOLDEM_LOG + 19}`);
    expect(state.log[state.log.length - 1].id).toBe(MAX_HOLDEM_LOG + 22);
  });
});
