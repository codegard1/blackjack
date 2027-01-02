import { StoreName } from '../enums';

/** The games the casino offers */
export type CasinoGame = 'blackjack' | 'holdem';

export const CASINO_GAMES: readonly { id: CasinoGame; name: string }[] = [
  { id: 'blackjack', name: 'Blackjack' },
  { id: 'holdem', name: "Texas Hold'em" },
];

export const isCasinoGame = (value: unknown): value is CasinoGame => value === 'blackjack' || value === 'holdem';

/** The name of a game as players see it */
export const gameName = (game: CasinoGame): string => CASINO_GAMES.find((item) => item.id === game)?.name ?? game;

/** The game this browser last had open; blackjack when there is none */
export function loadActiveGame(): CasinoGame {
  try {
    const raw = localStorage.getItem(StoreName.CASINOSTORE);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    const game = typeof parsed === 'object' && parsed !== null ? (parsed as { game?: unknown }).game : undefined;
    return isCasinoGame(game) ? game : 'blackjack';
  } catch {
    return 'blackjack';
  }
}

/** Remember which game is open, so a reload returns to it */
export function saveActiveGame(game: CasinoGame): void {
  try {
    localStorage.setItem(StoreName.CASINOSTORE, JSON.stringify({ game }));
  } catch {
    // storage can be full or unavailable; the choice then lasts until the page closes
  }
}
