import { buildCardKeys, parseCard } from '../../functions/cards';
import { shuffleKeys } from '../../functions/deck';
import { PlayerKey, PlayingCardKey } from '../../types';
import { HandRank, evaluateHand } from './evaluate';
import {
  HOLDEM_LIMITS,
  HOLDEM_STATE_VERSION,
  HoldemLimits,
  HoldemMove,
  HoldemOptions,
  HoldemPot,
  HoldemSeat,
  HoldemSeatInput,
  HoldemState,
  HoldemStreet,
  Rng,
} from './types';

/** Entries kept in the hand history */
export const MAX_HOLDEM_LOG = 300;

/** An empty table: no seats, no hand */
export function createHoldemState(limits: HoldemLimits = HOLDEM_LIMITS): HoldemState {
  return {
    version: HOLDEM_STATE_VERSION,
    phase: 'idle',
    handNumber: 0,
    street: 'preflop',
    seats: [],
    deck: [],
    board: [],
    currentBet: 0,
    betsThisStreet: 0,
    pots: [],
    isShowdown: false,
    summary: [],
    isWalletSettled: true,
    log: [],
    limits: { ...limits },
    updatedAt: 0,
  };
}

/** A card as a player would write it, e.g. K♠ or 10♥ */
export function shortCardName(key: PlayingCardKey): string {
  const card = parseCard(key);
  return `${card.sort.name}${card.suit.icon}`;
}

/** Whether the seat is in the hand: dealt in and not folded */
export const isLive = (seat: HoldemSeat): boolean => seat.isDealtIn && !seat.hasFolded;

/** Whether the seat can be dealt into the next hand: present, with at least a big blind */
export const canPlay = (seat: HoldemSeat, limits: HoldemLimits): boolean => !seat.away && seat.stack >= limits.bigBlind;

/** Whether another hand can be dealt: none is in play and two seats can play */
export function canDeal(state: HoldemState): boolean {
  return state.phase !== 'playing' && state.seats.filter((seat) => canPlay(seat, state.limits)).length >= 2;
}

/** Every chip put in during the hand in play, or the last one */
export function potTotal(state: HoldemState): number {
  return state.seats.reduce((sum, seat) => sum + (seat.isDealtIn ? seat.handBet : 0), 0);
}

/** The size of a bet or raise on the street in play */
export function betSize(state: HoldemState): number {
  return state.street === 'preflop' || state.street === 'flop' ? state.limits.smallBet : state.limits.bigBet;
}

function addLog(state: HoldemState, text: string): HoldemState {
  const last = state.log[state.log.length - 1];
  const log = state.log.length >= MAX_HOLDEM_LOG ? state.log.slice(-(MAX_HOLDEM_LOG - 1)) : state.log;
  return { ...state, log: [...log, { id: (last?.id ?? 0) + 1, hand: state.handNumber, text }] };
}

function updateSeat(state: HoldemState, key: PlayerKey, change: (seat: HoldemSeat) => HoldemSeat): HoldemState {
  return { ...state, seats: state.seats.map((seat) => (seat.key === key ? change(seat) : seat)) };
}

function emptySeat(input: HoldemSeatInput): HoldemSeat {
  return {
    key: input.key,
    title: input.title,
    isNPC: input.isNPC,
    stack: input.stack,
    ...(input.away ? { away: input.away } : {}),
    isDealtIn: false,
    hole: [],
    streetBet: 0,
    handBet: 0,
    hasFolded: false,
    isAllIn: false,
    hasActed: false,
    lossStreak: 0,
  };
}

/**
 * Set who sits at the table and what each has in front of them, between hands only.
 * A seat that stays keeps its cards and result from the last hand, so they can still be read.
 * @param state - Current table
 * @param inputs - The seats, in seating order
 * @returns A new state, or `state` unchanged while a hand is in play or when nothing differs
 */
export function seatPlayers(state: HoldemState, inputs: readonly HoldemSeatInput[]): HoldemState {
  if (state.phase === 'playing') return state;
  const seats = inputs.map((input): HoldemSeat => {
    const existing = state.seats.find((seat) => seat.key === input.key);
    if (!existing) return emptySeat(input);
    const away = input.away || undefined;
    if (existing.title === input.title && existing.isNPC === input.isNPC && existing.stack === input.stack && existing.away === away) {
      return existing;
    }
    const { away: _previousAway, ...rest } = existing;
    return { ...rest, title: input.title, isNPC: input.isNPC, stack: input.stack, ...(away ? { away } : {}) };
  });
  const isUnchanged = seats.length === state.seats.length && seats.every((seat, index) => seat === state.seats[index]);
  return isUnchanged ? state : { ...state, seats };
}

/** Move chips from a seat's stack into the pot; a seat that cannot cover the amount puts in all it has */
function pay(seat: HoldemSeat, amount: number): HoldemSeat {
  const paid = Math.min(seat.stack, Math.max(0, amount));
  const stack = seat.stack - paid;
  return { ...seat, stack, streetBet: seat.streetBet + paid, handBet: seat.handBet + paid, isAllIn: stack === 0 };
}

/**
 * The amount a seat must match to stay in. When every other seat in the hand is all-in,
 * that is only as much as the largest of them has put in: there is nobody to pay more to.
 */
function facingBet(state: HoldemState, seat: HoldemSeat): number {
  const others = state.seats.filter((other) => isLive(other) && other.key !== seat.key);
  if (others.some((other) => !other.isAllIn)) return state.currentBet;
  return Math.min(state.currentBet, Math.max(0, ...others.map((other) => other.streetBet)));
}

function needsToAct(state: HoldemState, seat: HoldemSeat): boolean {
  if (!isLive(seat) || seat.isAllIn) return false;
  if (seat.streetBet < facingBet(state, seat)) return true;
  const canOthersAct = state.seats.some((other) => isLive(other) && other.key !== seat.key && !other.isAllIn);
  return canOthersAct && !seat.hasActed;
}

/**
 * What the seat to act may do. Bets and raises are a fixed size, up to a cap per street.
 * A seat without the chips for a call, bet or raise may put in all it has; a short all-in
 * raise does not reopen the betting for seats that have already acted.
 * @param state - Current table
 * @param key - The seat asking
 * @returns The seat's options, or undefined when it is not that seat's turn
 */
export function holdemOptions(state: HoldemState, key: PlayerKey): HoldemOptions | undefined {
  if (state.phase !== 'playing' || state.toAct !== key) return undefined;
  const seat = state.seats.find((item) => item.key === key);
  if (!seat || !isLive(seat) || seat.isAllIn) return undefined;

  const callAmount = Math.min(seat.stack, Math.max(0, facingBet(state, seat) - seat.streetBet));
  const canOthersAct = state.seats.some((other) => isLive(other) && other.key !== key && !other.isAllIn);
  const canRaise = canOthersAct && !seat.hasActed && state.betsThisStreet < state.limits.maxBets && seat.stack > callAmount;
  const fullRaiseTo = (state.betsThisStreet + 1) * betSize(state);
  const raiseAmount = canRaise ? Math.min(seat.stack, fullRaiseTo - seat.streetBet) : 0;

  return {
    canFold: callAmount > 0,
    canCheck: callAmount === 0,
    callAmount,
    isCallAllIn: callAmount > 0 && callAmount === seat.stack,
    canRaise,
    raiseMove: state.currentBet === 0 ? 'bet' : 'raise',
    raiseTo: seat.streetBet + raiseAmount,
    raiseAmount,
    isRaiseAllIn: canRaise && raiseAmount === seat.stack,
  };
}

const NEXT_STREET: Record<Exclude<HoldemStreet, 'river'>, HoldemStreet> = { preflop: 'flop', flop: 'turn', turn: 'river' };
const STREET_LABEL: Record<HoldemStreet, string> = { preflop: 'Before the flop', flop: 'Flop', turn: 'Turn', river: 'River' };

/** Turn over the next street's cards and clear the street's bets */
function dealStreet(state: HoldemState): HoldemState {
  if (state.street === 'river') return state;
  const street = NEXT_STREET[state.street];
  const count = street === 'flop' ? 3 : 1;
  const dealt = state.deck.slice(0, count);
  const next: HoldemState = {
    ...state,
    street,
    deck: state.deck.slice(count),
    board: [...state.board, ...dealt],
    currentBet: 0,
    betsThisStreet: 0,
    seats: state.seats.map((seat) => ({
      ...seat,
      streetBet: 0,
      hasActed: false,
      lastAction: seat.hasFolded || seat.isAllIn ? seat.lastAction : undefined,
    })),
  };
  return addLog(next, `${STREET_LABEL[street]}: ${dealt.map(shortCardName).join(' ')}`);
}

/**
 * Split the chips in play into a main pot and side pots. A seat can win only as much from
 * each other seat as it put in itself, so each all-in amount caps a pot.
 * @param seats - The seats, with what each put in this hand
 * @returns The pots, the main pot first, each with the seats that can win it
 */
export function buildPots(seats: readonly HoldemSeat[]): Omit<HoldemPot, 'winners'>[] {
  const dealt = seats.filter((seat) => seat.isDealtIn);
  const live = dealt.filter((seat) => !seat.hasFolded);
  const levels = [...new Set(live.map((seat) => seat.handBet))].filter((level) => level > 0).sort((a, b) => a - b);
  const pots: Omit<HoldemPot, 'winners'>[] = [];
  let previous = 0;
  for (const level of levels) {
    const amount = dealt.reduce((sum, seat) => sum + Math.min(seat.handBet, level) - Math.min(seat.handBet, previous), 0);
    if (amount > 0) {
      pots.push({ amount, eligible: live.filter((seat) => seat.handBet >= level).map((seat) => seat.key) });
    }
    previous = level;
  }
  // chips that no pot above covers stay in the last pot, so none go missing
  const total = dealt.reduce((sum, seat) => sum + seat.handBet, 0);
  const covered = pots.reduce((sum, pot) => sum + pot.amount, 0);
  if (total > covered && pots.length > 0) pots[pots.length - 1].amount += total - covered;
  return pots;
}

const joinNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** End the hand: return an uncalled bet, award each pot, and record how every seat did */
function finishHand(state: HoldemState, isShowdown: boolean): HoldemState {
  let next = state;

  // a bet nobody matched goes back to the seat that made it
  const byBet = state.seats.filter((seat) => seat.isDealtIn).sort((a, b) => b.handBet - a.handBet);
  if (byBet.length > 1 && isLive(byBet[0]) && byBet[0].handBet > byBet[1].handBet) {
    const refund = byBet[0].handBet - byBet[1].handBet;
    next = updateSeat(next, byBet[0].key, (seat) => ({ ...seat, stack: seat.stack + refund, handBet: seat.handBet - refund }));
    next = addLog(next, `$${refund} that nobody called goes back to ${byBet[0].title}`);
  }

  const live = next.seats.filter(isLive);
  const hands = new Map<PlayerKey, HandRank>();
  if (isShowdown) {
    for (const seat of live) hands.set(seat.key, evaluateHand([...seat.hole, ...next.board]));
  }

  const pots: HoldemPot[] = buildPots(next.seats).map((pot) => {
    if (!isShowdown) return { ...pot, winners: pot.eligible.slice() };
    const best = Math.max(...pot.eligible.map((key) => hands.get(key)?.score ?? 0));
    return { ...pot, winners: pot.eligible.filter((key) => (hands.get(key)?.score ?? 0) === best) };
  });

  // an odd chip goes to the first winner left of the button
  const buttonIndex = Math.max(0, next.seats.findIndex((seat) => seat.key === next.buttonKey));
  const order = next.seats.map((_, index) => next.seats[(buttonIndex + 1 + index) % next.seats.length].key);
  const won: Record<PlayerKey, number> = {};
  for (const pot of pots) {
    const share = Math.floor(pot.amount / pot.winners.length);
    let odd = pot.amount - share * pot.winners.length;
    for (const key of order) {
      if (!pot.winners.includes(key)) continue;
      won[key] = (won[key] ?? 0) + share + (odd > 0 ? 1 : 0);
      if (odd > 0) odd--;
    }
  }

  const titleOf = (key: PlayerKey): string => next.seats.find((seat) => seat.key === key)?.title ?? key;
  if (isShowdown) {
    for (const seat of live) {
      next = addLog(next, `${seat.title} shows ${seat.hole.map(shortCardName).join(' ')}: ${hands.get(seat.key)?.name ?? ''}`);
    }
  }
  const summary: string[] = [];
  pots.forEach((pot, index) => {
    const label = pots.length === 1 ? 'the pot' : index === 0 ? 'the main pot' : pots.length === 2 ? 'the side pot' : `side pot ${index}`;
    const names = joinNames(pot.winners.map(titleOf));
    const verb = pot.winners.length > 1 ? 'split' : 'wins';
    const handName = isShowdown ? hands.get(pot.winners[0])?.name : undefined;
    const line = `${names} ${verb} ${label} of $${pot.amount}${handName && pot.eligible.length > 1 ? ` with ${handName}` : ''}`;
    summary.push(line);
    next = addLog(next, line);
  });

  const seats = next.seats.map((seat): HoldemSeat => {
    if (!seat.isDealtIn) return seat;
    const collected = won[seat.key] ?? 0;
    const net = collected - seat.handBet;
    const hand = hands.get(seat.key);
    const isWinner = isShowdown
      ? pots.some((pot) => pot.eligible.length > 1 && pot.winners.includes(seat.key))
      : isLive(seat);
    return {
      ...seat,
      stack: seat.stack + collected,
      lossStreak: net < 0 ? seat.lossStreak + 1 : net > 0 ? 0 : seat.lossStreak,
      result: {
        won: collected,
        net,
        isWinner,
        ...(hand ? { handName: hand.name, best: hand.cards } : {}),
      },
    };
  });

  return { ...next, seats, pots, summary, isShowdown, phase: 'complete', toAct: undefined, isWalletSettled: false };
}

/**
 * Find who acts next, starting after `fromKey`. When nobody has anything left to do on the
 * street the next one is dealt, and so on until someone must act or the hand is over.
 */
function advance(state: HoldemState, fromKey: PlayerKey): HoldemState {
  let next = state;
  let from = fromKey;
  for (;;) {
    if (next.seats.filter(isLive).length <= 1) return finishHand(next, false);
    const start = Math.max(0, next.seats.findIndex((seat) => seat.key === from));
    for (let step = 1; step <= next.seats.length; step++) {
      const seat = next.seats[(start + step) % next.seats.length];
      if (needsToAct(next, seat)) return { ...next, toAct: seat.key };
    }
    if (next.street === 'river') return finishHand(next, true);
    next = dealStreet(next);
    from = next.buttonKey ?? from;
  }
}

/**
 * Deal a new hand: move the button, post the blinds and deal two cards to every seat that
 * can play. Heads-up, the button posts the small blind and acts first before the flop.
 * @param state - Current table, with no hand in play
 * @param rng - Random source for the shuffle and the first button
 * @returns A new state with the hand under way, or `state` unchanged when no hand can be dealt
 */
export function dealHand(state: HoldemState, rng: Rng): HoldemState {
  if (!canDeal(state)) return state;
  const { limits, seats } = state;
  const players = seats.filter((seat) => canPlay(seat, limits));
  const playerAfter = (seat: HoldemSeat): HoldemSeat => {
    const index = seats.indexOf(seat);
    for (let step = 1; step <= seats.length; step++) {
      const candidate = seats[(index + step) % seats.length];
      if (canPlay(candidate, limits)) return candidate;
    }
    return seat;
  };

  // the button moves one player along each hand; the first button is drawn at random
  const previousButton = seats.find((seat) => seat.key === state.buttonKey);
  const button = previousButton ? playerAfter(previousButton) : players[Math.floor(rng() * players.length)];
  const smallBlind = players.length === 2 ? button : playerAfter(button);
  const bigBlind = playerAfter(smallBlind);

  // cards go round one at a time, starting left of the button
  const order: PlayerKey[] = [];
  let seat = button;
  for (let index = 0; index < players.length; index++) {
    seat = playerAfter(seat);
    order.push(seat.key);
  }
  const deck = shuffleKeys(buildCardKeys(1), rng);
  const holeFor = (key: PlayerKey): PlayingCardKey[] => {
    const index = order.indexOf(key);
    return index < 0 ? [] : [deck[index], deck[order.length + index]];
  };

  let next: HoldemState = {
    ...state,
    phase: 'playing',
    handNumber: state.handNumber + 1,
    street: 'preflop',
    buttonKey: button.key,
    smallBlindKey: smallBlind.key,
    bigBlindKey: bigBlind.key,
    toAct: undefined,
    deck: deck.slice(order.length * 2),
    board: [],
    currentBet: limits.bigBlind,
    betsThisStreet: 1,
    pots: [],
    summary: [],
    isShowdown: false,
    isWalletSettled: false,
    seats: seats.map((item): HoldemSeat => {
      const { result: _result, lastAction: _lastAction, ...rest } = item;
      return {
        ...rest,
        isDealtIn: order.includes(item.key),
        hole: holeFor(item.key),
        streetBet: 0,
        handBet: 0,
        hasFolded: false,
        isAllIn: false,
        hasActed: false,
      };
    }),
  };
  next = addLog(next, `Hand ${next.handNumber}: ${button.title} has the button`);
  const post = (key: PlayerKey, amount: number, label: string) => {
    next = updateSeat(next, key, (item) => ({ ...pay(item, amount), lastAction: label }));
    const posted = next.seats.find((item) => item.key === key);
    next = addLog(next, `${posted?.title ?? key} posts the ${label.toLowerCase()}, $${posted?.streetBet ?? 0}`);
  };
  post(smallBlind.key, limits.smallBlind, 'Small blind');
  post(bigBlind.key, limits.bigBlind, 'Big blind');
  return advance(next, bigBlind.key);
}

/**
 * Play a move for the seat whose turn it is, then pass the turn on, dealing the next
 * street or ending the hand when the betting is done.
 * @param state - Current table
 * @param key - The seat making the move
 * @param move - fold, check, call, bet or raise
 * @returns A new state, or `state` unchanged when the move is not allowed
 */
export function applyMove(state: HoldemState, key: PlayerKey, move: HoldemMove): HoldemState {
  const options = holdemOptions(state, key);
  const seat = state.seats.find((item) => item.key === key);
  if (!options || !seat) return state;

  let next = state;
  switch (move) {
    case 'fold': {
      if (!options.canFold) return state;
      next = updateSeat(next, key, (item) => ({ ...item, hasFolded: true, hasActed: true, lastAction: 'Fold' }));
      next = addLog(next, `${seat.title} folds`);
      break;
    }
    case 'check': {
      if (!options.canCheck) return state;
      next = updateSeat(next, key, (item) => ({ ...item, hasActed: true, lastAction: 'Check' }));
      next = addLog(next, `${seat.title} checks`);
      break;
    }
    case 'call': {
      if (options.callAmount <= 0) return state;
      next = updateSeat(next, key, (item) => ({
        ...pay(item, options.callAmount),
        hasActed: true,
        lastAction: options.isCallAllIn ? 'All-in' : 'Call',
      }));
      next = addLog(next, `${seat.title} calls $${options.callAmount}${options.isCallAllIn ? ' and is all-in' : ''}`);
      break;
    }
    case 'bet':
    case 'raise': {
      if (!options.canRaise || move !== options.raiseMove) return state;
      const fullRaiseTo = (state.betsThisStreet + 1) * betSize(state);
      const isFull = options.raiseTo >= fullRaiseTo;
      next = {
        ...next,
        currentBet: Math.max(next.currentBet, options.raiseTo),
        betsThisStreet: next.betsThisStreet + (isFull ? 1 : 0),
        seats: next.seats.map((item): HoldemSeat => {
          if (item.key === key) {
            return { ...pay(item, options.raiseAmount), hasActed: true, lastAction: options.isRaiseAllIn ? 'All-in' : move === 'bet' ? 'Bet' : 'Raise' };
          }
          // a full bet or raise gives every other seat another turn
          return isFull && isLive(item) && !item.isAllIn ? { ...item, hasActed: false } : item;
        }),
      };
      next = addLog(next, `${seat.title} ${move === 'bet' ? 'bets' : 'raises to'} $${options.raiseTo}${options.isRaiseAllIn ? ' and is all-in' : ''}`);
      break;
    }
    default:
      return state;
  }
  return advance(next, key);
}

/** Add lines to the hand history, e.g. what happened away from the table between hands */
export function addNotes(state: HoldemState, notes: readonly string[]): HoldemState {
  return notes.reduce((next, text) => addLog(next, text), state);
}
