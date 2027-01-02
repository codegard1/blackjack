import { Dispatch, createContext, useContext } from 'react';
import { createHoldemState } from './engine';
import { HoldemAction } from './reducer';
import { HoldemState } from './types';

export type HoldemTableValue = {
  state: HoldemState;
  dispatch: Dispatch<HoldemAction>;
};

/** The Hold'em table and its dispatch; App holds the table so the header and settings can reach it */
export const HoldemContext = createContext<HoldemTableValue>({ state: createHoldemState(), dispatch: () => { } });

export const useHoldemContext = (): HoldemTableValue => useContext(HoldemContext);
