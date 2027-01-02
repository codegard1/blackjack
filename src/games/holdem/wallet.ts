import { BOTS } from '../../characters';
import { botAccountsFor, selectedHuman, walletOf } from '../../functions/profiles';
import { advanceAccountWork, appendBalance, getWorkTask, startAccountWork } from '../../functions/work';
import { BotAccountState, ProfileState } from '../../types';
import { HoldemLimits, HoldemSeatInput, HoldemState } from './types';

/**
 * Who sits at the Hold'em table: the selected human, then the chosen computer players.
 * Each brings their wallet. A character who is away working keeps a seat but is not dealt
 * in. The dealer deals and does not play.
 * @param profiles - The player profiles
 * @returns The seats, in seating order
 */
export function holdemSeatInputs(profiles: ProfileState): HoldemSeatInput[] {
  const human = selectedHuman(profiles);
  const accounts = botAccountsFor(profiles);
  return [
    { key: human.id, title: human.name, isNPC: false, stack: walletOf(human) },
    ...BOTS.filter((bot) => profiles.opponentIds.includes(bot.id)).map((bot): HoldemSeatInput => {
      const account = accounts[bot.id];
      const away = account.work
        ? account.work.status === 'ready' ? 'ready to return' : getWorkTask(account.work.taskId).shortLabel
        : undefined;
      return { key: bot.id, title: bot.name, isNPC: true, stack: account.bank, ...(away ? { away } : {}) };
    }),
  ];
}

/** A key that changes whenever the seats do, for deciding when to seat the table again */
export const seatInputsKey = (inputs: readonly HoldemSeatInput[]): string =>
  inputs.map((input) => `${input.key}:${input.title}:${input.stack}:${input.away ?? ''}`).join('|');

/** What a finished hand, or a look round the table, changes in the player profiles */
export type HoldemSettlement = {
  /** each human's wallet after the hand */
  banks: Record<string, number>;
  /** the characters' accounts that changed */
  botAccounts: Record<string, BotAccountState>;
  /** what happened away from the table, for the hand history */
  notes: string[];
};

/**
 * Carry a finished hand back to the wallets. Every seat that played takes its stack home.
 * A character left without a big blind goes to work, and a day passes for every character
 * who was already away, as it does after a hand of blackjack.
 * @param state - The table, with a hand just finished
 * @param profiles - The player profiles as they stood during the hand
 * @returns The wallets and accounts to save, and notes for the hand history
 */
export function settleHoldemWallets(state: HoldemState, profiles: ProfileState): HoldemSettlement {
  const accounts = botAccountsFor(profiles);
  const settlement: HoldemSettlement = { banks: {}, botAccounts: {}, notes: [] };

  for (const bot of BOTS) {
    const account = accounts[bot.id];
    const seat = state.seats.find((item) => item.key === bot.id);
    if (account.work) {
      const step = advanceAccountWork(bot, account);
      if (step.account !== account) settlement.botAccounts[bot.id] = step.account;
      settlement.notes.push(...step.notes.map((note) => `${bot.name} ${note.text}`));
    } else if (seat?.isDealtIn) {
      let next: BotAccountState = { ...account, bank: seat.stack, balanceHistory: appendBalance(account.balanceHistory, seat.stack) };
      if (seat.stack < state.limits.bigBlind) {
        const step = startAccountWork(bot, next);
        next = step.account;
        settlement.notes.push(...step.notes.map((note) => `${bot.name} ${note.text}`));
      }
      settlement.botAccounts[bot.id] = next;
    }
  }

  for (const seat of state.seats) {
    if (!seat.isNPC && seat.isDealtIn) settlement.banks[seat.key] = seat.stack;
  }
  return settlement;
}

/**
 * Send to work every chosen character who is at the table without a big blind, which can
 * happen when they arrive short from another game. Without this they would hold a seat
 * they can never play from.
 * @param profiles - The player profiles
 * @param limits - The table's stakes
 * @returns The accounts to save and notes for the hand history; both empty when nobody is short
 */
export function sendShortStacksToWork(profiles: ProfileState, limits: HoldemLimits): HoldemSettlement {
  const accounts = botAccountsFor(profiles);
  const settlement: HoldemSettlement = { banks: {}, botAccounts: {}, notes: [] };
  for (const bot of BOTS) {
    const account = accounts[bot.id];
    if (!profiles.opponentIds.includes(bot.id) || account.work || account.bank >= limits.bigBlind) continue;
    const step = startAccountWork(bot, account);
    settlement.botAccounts[bot.id] = step.account;
    settlement.notes.push(...step.notes.map((note) => `${bot.name} ${note.text}`));
  }
  return settlement;
}
