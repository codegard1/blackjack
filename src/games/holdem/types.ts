import { PlayerKey, PlayingCardKey } from '../../types';

/** Bump when the saved shape of HoldemState changes; an older save is dropped */
export const HOLDEM_STATE_VERSION = 1;

export type HoldemStreet = 'preflop' | 'flop' | 'turn' | 'river';

/** idle: no hand dealt yet; playing: a hand is in play; complete: the hand is over and paid out */
export type HoldemPhase = 'idle' | 'playing' | 'complete';

export type HoldemMove = 'fold' | 'check' | 'call' | 'bet' | 'raise';

/** The stakes of a fixed-limit table */
export type HoldemLimits = {
  smallBlind: number;
  bigBlind: number;
  /** the size of every bet and raise before and on the flop */
  smallBet: number;
  /** the size of every bet and raise on the turn and river */
  bigBet: number;
  /** bets and raises allowed on one street: a bet and three raises */
  maxBets: number;
};

export const HOLDEM_LIMITS: HoldemLimits = {
  smallBlind: 10,
  bigBlind: 20,
  smallBet: 20,
  bigBet: 40,
  maxBets: 4,
};

/** How a hand ended for one seat */
export type HoldemSeatResult = {
  /** chips collected from the pots */
  won: number;
  /** chips collected less chips put in; negative when the seat lost */
  net: number;
  isWinner: boolean;
  /** the seat's hand, when it was shown */
  handName?: string;
  /** the five cards that make the hand, when it was shown */
  best?: PlayingCardKey[];
};

export type HoldemSeat = {
  /** the player's profile id */
  key: PlayerKey;
  title: string;
  isNPC: boolean;
  /** chips in front of the seat, not in the pot */
  stack: number;
  /** what keeps the seat from playing, e.g. "herding goats"; such a seat is never dealt in */
  away?: string;
  /** dealt into the hand in play, or the last one */
  isDealtIn: boolean;
  hole: PlayingCardKey[];
  /** chips put in on this street */
  streetBet: number;
  /** chips put in this hand */
  handBet: number;
  hasFolded: boolean;
  isAllIn: boolean;
  /** has acted since the last full bet or raise on this street */
  hasActed: boolean;
  /** the seat's last move, as a label */
  lastAction?: string;
  /** hands lost in a row; pushes a computer player with tilt to loosen up */
  lossStreak: number;
  result?: HoldemSeatResult;
};

/** Who can sit at the table, from the player profiles */
export type HoldemSeatInput = Pick<HoldemSeat, 'key' | 'title' | 'isNPC' | 'stack' | 'away'>;

/** A main or side pot, and who won it */
export type HoldemPot = {
  amount: number;
  /** the seats that can win this pot */
  eligible: PlayerKey[];
  winners: PlayerKey[];
};

export type HoldemLogEntry = {
  id: number;
  /** the hand the entry belongs to; 0 before the first */
  hand: number;
  text: string;
};

export type HoldemState = {
  version: number;
  phase: HoldemPhase;
  handNumber: number;
  street: HoldemStreet;
  /** in seating order; play runs in this order, wrapping around */
  seats: HoldemSeat[];
  buttonKey?: PlayerKey;
  smallBlindKey?: PlayerKey;
  bigBlindKey?: PlayerKey;
  /** the seat whose turn it is, while a hand is in play */
  toAct?: PlayerKey;
  /** cards not yet dealt, the next one first */
  deck: PlayingCardKey[];
  board: PlayingCardKey[];
  /** the highest amount any seat has put in on this street; the amount to match */
  currentBet: number;
  /** full bets and raises made on this street; the big blind counts as the first before the flop */
  betsThisStreet: number;
  /** the pots of the last finished hand */
  pots: HoldemPot[];
  /** whether the last finished hand went to a showdown, so the remaining hands are shown */
  isShowdown: boolean;
  /** who won what in the last finished hand, a line for each pot */
  summary: string[];
  /** whether the last finished hand's results have been carried back to the players' wallets */
  isWalletSettled: boolean;
  log: HoldemLogEntry[];
  limits: HoldemLimits;
  /** when the state last changed, in milliseconds */
  updatedAt: number;
};

/** What the seat to act may do, and what each move costs */
export type HoldemOptions = {
  canFold: boolean;
  canCheck: boolean;
  /** chips a call takes; 0 when there is nothing to call */
  callAmount: number;
  isCallAllIn: boolean;
  canRaise: boolean;
  /** 'bet' when nobody has bet on this street, otherwise 'raise' */
  raiseMove: 'bet' | 'raise';
  /** what the seat will have in on this street after betting or raising */
  raiseTo: number;
  /** chips a bet or raise takes */
  raiseAmount: number;
  isRaiseAllIn: boolean;
};

export type Rng = () => number;
