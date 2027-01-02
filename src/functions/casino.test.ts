import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreName } from '../enums';
import { CASINO_GAMES, gameName, isCasinoGame, loadActiveGame, saveActiveGame } from './casino';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the casino game choice', () => {
  it('names each game', () => {
    expect(CASINO_GAMES.map((game) => game.id)).toEqual(['blackjack', 'holdem']);
    expect(gameName('blackjack')).toBe('Blackjack');
    expect(gameName('holdem')).toBe("Texas Hold'em");
    expect(isCasinoGame('holdem')).toBe(true);
    expect(isCasinoGame('poker')).toBe(false);
  });

  it('opens blackjack when nothing valid is saved', () => {
    expect(loadActiveGame()).toBe('blackjack');
    for (const raw of ['not json', '"holdem"', '{"game":"roulette"}', 'null']) {
      localStorage.setItem(StoreName.CASINOSTORE, raw);
      expect(loadActiveGame()).toBe('blackjack');
    }
  });

  it('returns to the game that was saved', () => {
    saveActiveGame('holdem');
    expect(loadActiveGame()).toBe('holdem');
    saveActiveGame('blackjack');
    expect(loadActiveGame()).toBe('blackjack');
  });

  it('carries on when storage refuses the write', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(() => saveActiveGame('holdem')).not.toThrow();
  });
});
