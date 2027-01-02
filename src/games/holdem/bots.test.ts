import { describe, expect, it } from 'vitest';
import { seededRandom } from '../../functions/random';
import { chenScore, decideHoldemMove, estimateEquity } from './bots';
import { applyMove, dealHand, holdemOptions } from './engine';
import { cards, chipsInPlay, dealRigged, tableOf } from './testHelpers';
import { HoldemMove, HoldemState } from './types';

describe('chenScore', () => {
  it.each([
    ['As Ad', 20],
    ['Ks Kd', 16],
    ['Qs Qd', 14],
    ['As Ks', 12],
    ['As Kd', 10],
    ['Js 10s', 9],
    ['10s 9s', 8],
    ['As 2s', 7],
    ['5s 5d', 5],
    ['2s 2d', 5],
    ['Ks 10d', 6],
    ['Qs 8d', 3],
    ['7s 2d', -1],
  ])('scores %s as %i', (hole, score) => {
    expect(chenScore(cards(hole))).toBe(score);
  });

  it('scores an incomplete hand as nothing', () => {
    expect(chenScore(cards('As'))).toBe(0);
  });
});

describe('estimateEquity', () => {
  it('rates aces far above seven-deuce before the flop', () => {
    const aces = estimateEquity(cards('As Ad'), [], 1, seededRandom(1), 1500);
    const trash = estimateEquity(cards('7s 2d'), [], 1, seededRandom(1), 1500);
    expect(aces).toBeGreaterThan(0.8);
    expect(aces).toBeLessThan(0.9);
    expect(trash).toBeGreaterThan(0.28);
    expect(trash).toBeLessThan(0.42);
  });

  it('falls as more opponents stay in', () => {
    const one = estimateEquity(cards('As Ad'), [], 1, seededRandom(2), 1000);
    const four = estimateEquity(cards('As Ad'), [], 4, seededRandom(2), 1000);
    expect(four).toBeLessThan(one);
    expect(four).toBeGreaterThan(0.45);
  });

  it('knows an unbeatable hand, a dead one, and a certain split', () => {
    expect(estimateEquity(cards('As Ks'), cards('Qs Js 10s 2d 3c'), 3, seededRandom(3), 200)).toBe(1);
    // the board's quads with an ace play for everyone; nobody can do better
    expect(estimateEquity(cards('2c 3d'), cards('Ks Kd Kh Kc As'), 1, seededRandom(3), 200)).toBe(0.5);
    // a pair of twos against a board that pairs nothing still loses to most hands
    expect(estimateEquity(cards('2c 3d'), cards('As Kd Qh 9c 7s'), 4, seededRandom(3), 400)).toBeLessThan(0.05);
  });

  it('is a sure thing with nobody to beat', () => {
    expect(estimateEquity(cards('7s 2d'), [], 0, seededRandom(1))).toBe(1);
    expect(estimateEquity(cards('7s 2d'), [], 1, seededRandom(1), 0)).toBe(1);
  });
});

/** Play a table of computer players for a number of hands, checking every move */
function playHands(stacks: Record<string, number>, hands: number, seed: number): { state: HoldemState; moves: Record<string, Record<string, number>> } {
  const rng = seededRandom(seed);
  let state = tableOf(stacks);
  const total = chipsInPlay(state);
  const moves: Record<string, Record<string, number>> = {};
  for (let hand = 0; hand < hands; hand++) {
    const dealt = dealHand(state, rng);
    if (dealt === state) break;
    state = dealt;
    let steps = 0;
    while (state.phase === 'playing') {
      const key = state.toAct ?? '';
      const options = holdemOptions(state, key);
      const move = decideHoldemMove(state, key, rng, 24);
      expect(options).toBeDefined();
      expect(move).toBeDefined();
      const next = applyMove(state, key, move as HoldemMove);
      // every move a computer player chooses is one it may make
      expect(next).not.toBe(state);
      if (state.street === 'preflop') {
        moves[key] ??= {};
        moves[key][move as string] = (moves[key][move as string] ?? 0) + 1;
      }
      state = next;
      expect(chipsInPlay(state)).toBe(total);
      expect(++steps).toBeLessThan(200);
    }
    expect(state.seats.every((seat) => seat.stack >= 0 && Number.isInteger(seat.stack))).toBe(true);
    const paid = state.pots.reduce((sum, pot) => sum + pot.amount, 0);
    const collected = state.seats.reduce((sum, seat) => sum + (seat.result?.won ?? 0), 0);
    expect(collected).toBe(paid);
  }
  return { state, moves };
}

describe('decideHoldemMove', () => {
  it('has nothing to say out of turn', () => {
    const state = dealRigged(tableOf({ hero: 1000, ogion: 1000 }), 'hero');
    expect(decideHoldemMove(state, 'ogion', seededRandom(1))).toBeUndefined();
    expect(decideHoldemMove(state, 'nobody', seededRandom(1))).toBeUndefined();
  });

  it('keeps every chip on the table over hundreds of hands, with only legal moves', () => {
    const { state } = playHands({ ogion: 1000, shevek: 1000, haber: 1000, 'genly-ai': 1000, stranger: 1000 }, 400, 11);
    expect(state.handNumber).toBeGreaterThan(100);
    expect(chipsInPlay(state)).toBe(5000);
  });

  it('plays short stacks and heads-up tables to the end', () => {
    const short = playHands({ ogion: 45, shevek: 70, haber: 25, 'genly-ai': 130 }, 300, 5);
    expect(chipsInPlay(short.state)).toBe(270);
    const duel = playHands({ haber: 200, shevek: 200 }, 300, 9);
    expect(chipsInPlay(duel.state)).toBe(400);
  });

  it('plays each character to type before the flop', () => {
    const { moves } = playHands({ ogion: 100000, shevek: 100000, haber: 100000, 'genly-ai': 100000 }, 500, 21);
    const rate = (key: string, move: string): number => {
      const all = Object.values(moves[key]).reduce((sum, count) => sum + count, 0);
      return (moves[key][move] ?? 0) / all;
    };
    // the rock folds most hands; the maniac raises far more than anyone
    expect(rate('ogion', 'fold')).toBeGreaterThan(rate('genly-ai', 'fold'));
    expect(rate('ogion', 'fold')).toBeGreaterThan(rate('haber', 'fold'));
    expect(rate('haber', 'raise')).toBeGreaterThan(rate('shevek', 'raise'));
    expect(rate('shevek', 'raise')).toBeGreaterThan(rate('ogion', 'raise'));
    // the tourist calls more than it raises
    expect(rate('genly-ai', 'call')).toBeGreaterThan(rate('genly-ai', 'raise'));
  });

  it('bets a monster and folds a hopeless hand to a bet', () => {
    const table = tableOf({ shevek: 1000, ogion: 1000 });
    const strong = dealRigged(table, 'shevek', { shevek: '2c 3d', ogion: 'As Ad' }, 'Ac Ah Kd 7s 9c');
    // ogion, the big blind, acts first after the flop holding four aces
    const flop = applyMove(applyMove(strong, 'shevek', 'call'), 'ogion', 'check');
    expect(flop.toAct).toBe('ogion');
    expect(decideHoldemMove(flop, 'ogion', seededRandom(4))).toBe('bet');
    // shevek holds nothing against that board and a bet
    const bet = applyMove(flop, 'ogion', 'bet');
    const turn = applyMove(applyMove(bet, 'shevek', 'call'), 'ogion', 'bet');
    const river = applyMove(applyMove(turn, 'shevek', 'call'), 'ogion', 'bet');
    expect(river.street).toBe('river');
    expect(decideHoldemMove(river, 'shevek', seededRandom(4))).toBe('fold');
  });
});
