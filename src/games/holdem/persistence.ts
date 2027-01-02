import { StoreName } from '../../enums';
import { createHoldemState } from './engine';
import { HOLDEM_STATE_VERSION, HoldemPot, HoldemSeat, HoldemState } from './types';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isCard = (value: unknown): value is string => typeof value === 'string' && /^(Club|Diamond|Heart|Spade)_([2-9]|1[0-4])$/.test(value);
const isCards = (value: unknown, max: number): value is string[] => Array.isArray(value) && value.length <= max && value.every(isCard);
const isOptionalKey = (value: unknown): boolean => value === undefined || typeof value === 'string';
const isKeys = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

function isSeat(value: unknown): value is HoldemSeat {
  if (!isRecord(value)) return false;
  const result = value.result;
  return typeof value.key === 'string'
    && typeof value.title === 'string'
    && typeof value.isNPC === 'boolean'
    && isAmount(value.stack)
    && (value.away === undefined || typeof value.away === 'string')
    && typeof value.isDealtIn === 'boolean'
    && isCards(value.hole, 2)
    && isAmount(value.streetBet)
    && isAmount(value.handBet)
    && typeof value.hasFolded === 'boolean'
    && typeof value.isAllIn === 'boolean'
    && typeof value.hasActed === 'boolean'
    && (value.lastAction === undefined || typeof value.lastAction === 'string')
    && isCount(value.lossStreak)
    && (result === undefined || (
      isRecord(result)
      && isAmount(result.won)
      && typeof result.net === 'number' && Number.isFinite(result.net)
      && typeof result.isWinner === 'boolean'
      && (result.handName === undefined || typeof result.handName === 'string')
      && (result.best === undefined || isCards(result.best, 5))
    ));
}

function isPot(value: unknown): value is HoldemPot {
  return isRecord(value) && isAmount(value.amount) && isKeys(value.eligible) && isKeys(value.winners);
}

/**
 * Whether a value read from storage is a Hold'em table this version can play on.
 * A hand in play must be whole: a seat to act that is at the table, and no card twice.
 */
export function isHoldemState(value: unknown): value is HoldemState {
  if (!isRecord(value) || value.version !== HOLDEM_STATE_VERSION) return false;
  const { limits, log, seats } = value;
  const isShapeValid = (value.phase === 'idle' || value.phase === 'playing' || value.phase === 'complete')
    && isCount(value.handNumber)
    && (value.street === 'preflop' || value.street === 'flop' || value.street === 'turn' || value.street === 'river')
    && Array.isArray(seats) && seats.length <= 10 && seats.every(isSeat)
    && isOptionalKey(value.buttonKey)
    && isOptionalKey(value.smallBlindKey)
    && isOptionalKey(value.bigBlindKey)
    && isOptionalKey(value.toAct)
    && isCards(value.deck, 52)
    && isCards(value.board, 5)
    && isAmount(value.currentBet)
    && isCount(value.betsThisStreet)
    && Array.isArray(value.pots) && value.pots.every(isPot)
    && typeof value.isShowdown === 'boolean'
    && isKeys(value.summary)
    && typeof value.isWalletSettled === 'boolean'
    && Array.isArray(log) && log.every((entry) => isRecord(entry) && isCount(entry.id) && isCount(entry.hand) && typeof entry.text === 'string')
    && isRecord(limits)
    && [limits.smallBlind, limits.bigBlind, limits.smallBet, limits.bigBet, limits.maxBets].every((item) => isCount(item) && item > 0)
    && typeof value.updatedAt === 'number';
  if (!isShapeValid) return false;

  const table = value as unknown as HoldemState;
  const cards = [...table.deck, ...table.board, ...table.seats.flatMap((seat) => seat.hole)];
  if (new Set(cards).size !== cards.length) return false;
  if (new Set(table.seats.map((seat) => seat.key)).size !== table.seats.length) return false;
  if (table.phase === 'playing') {
    const toAct = table.seats.find((seat) => seat.key === table.toAct);
    if (!toAct || !toAct.isDealtIn || toAct.hasFolded || toAct.isAllIn || toAct.hole.length !== 2) return false;
  }
  return true;
}

/** The saved Hold'em table, or an empty one when there is none or it cannot be used */
export function loadHoldemState(): HoldemState {
  try {
    const raw = localStorage.getItem(StoreName.HOLDEMSTORE);
    const parsed: unknown = raw ? JSON.parse(raw) : undefined;
    return isHoldemState(parsed) ? parsed : createHoldemState();
  } catch {
    return createHoldemState();
  }
}

/** Save the Hold'em table under one key, so a reload resumes the hand */
export function saveHoldemState(state: HoldemState): void {
  try {
    localStorage.setItem(StoreName.HOLDEMSTORE, JSON.stringify(state));
  } catch {
    // storage can be full or unavailable; the table still plays
  }
}
