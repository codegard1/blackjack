import { createContext, useContext } from 'react';
import { CasinoGame } from '../functions/casino';

export type CasinoContextValue = {
  /** the game on the table */
  game: CasinoGame;
  /** whether another game can be chosen now; not while a hand is in play */
  canSwitchGame: boolean;
  /** move to another game; ignored while a hand is in play */
  selectGame: (game: CasinoGame) => void;
  /** clear the Hold'em table, as when application data is cleared */
  resetHoldem: () => void;
};

/** Which game is open, and how to change it. Without a provider the game is blackjack. */
export const CasinoContext = createContext<CasinoContextValue>({
  game: 'blackjack',
  canSwitchGame: true,
  selectGame: () => { },
  resetHoldem: () => { },
});

export const useCasino = (): CasinoContextValue => useContext(CasinoContext);
