import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { STARTING_BANK } from './definitions';
import { StoreName } from './enums';
import { defaultProfileState, saveActiveGame, saveProfiles } from './functions';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- what the app saved, read back as it is
const saved = (store: StoreName): any => JSON.parse(localStorage.getItem(store)!);
const settle = () => act(async () => { await vi.dynamicImportSettled(); });

async function chooseGame(name: string) {
  fireEvent.click(screen.getByRole('button', { name: /^Game: / }));
  fireEvent.click(screen.getByRole('menuitemradio', { name }));
  await settle();
}

/** Profiles with Ogion chosen as the one opponent */
function seedOpponent() {
  const profiles = defaultProfileState();
  profiles.opponentIds = ['ogion'];
  saveProfiles(profiles);
}

it('opens Texas Hold\'em from the header, shows its rules, and returns to it after a reload', async () => {
  const first = render(<App />);
  expect(screen.getByRole('button', { name: 'Game: Blackjack' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Blackjack rules' })).toBeInTheDocument();

  await chooseGame("Texas Hold'em");
  expect(screen.getByRole('main', { name: "Texas Hold'em table" })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: "Game: Texas Hold'em" })).toBeInTheDocument();
  expect(saved(StoreName.CASINOSTORE)).toEqual({ game: 'holdem' });
  // nobody else is at the table yet, and the table says so
  expect(screen.getByRole('button', { name: 'Choose players' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: "Hold'em rules" }));
  await settle();
  const rules = screen.getByRole('dialog', { name: "Texas Hold'em rules" });
  expect(within(rules).getByText(/fixed-limit table: every bet and raise is \$20 before and on the flop, and \$40/)).toBeInTheDocument();
  expect(within(rules).getByText('Straight flush')).toBeInTheDocument();
  fireEvent.click(within(rules).getByRole('button', { name: 'OK' }));

  first.unmount();
  render(<App />);
  await settle();
  expect(screen.getByRole('main', { name: "Texas Hold'em table" })).toBeInTheDocument();

  await chooseGame('Blackjack');
  expect(screen.queryByRole('main', { name: "Texas Hold'em table" })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Start game' })).toBeInTheDocument();
  expect(saved(StoreName.CASINOSTORE)).toEqual({ game: 'blackjack' });
});

it('carries one wallet between the Hold\'em table and the blackjack table', async () => {
  seedOpponent();
  saveActiveGame('holdem');
  render(<App />);
  await settle();

  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Deal' }));
  // a hand is in play, so the game cannot be changed
  fireEvent.click(screen.getByRole('button', { name: /^Game: / }));
  expect(screen.getByText('Finish the hand to change games')).toBeInTheDocument();
  expect(screen.getByRole('menuitemradio', { name: 'Blackjack' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

  // fold when there is a bet to face and check otherwise, until the hand is over
  const nextHand = () => screen.queryByRole('button', { name: 'Next hand' });
  for (let waited = 0; waited < 120_000 && !nextHand(); waited += 1000) {
    const fold = screen.queryByRole('button', { name: 'Fold' });
    const check = screen.queryByRole('button', { name: 'Check' });
    if (fold && !fold.hasAttribute('disabled')) fireEvent.click(fold);
    else if (check) fireEvent.click(check);
    else act(() => { vi.advanceTimersByTime(1000); });
  }
  expect(nextHand()).toBeInTheDocument();

  const seats: { key: string; stack: number }[] = saved(StoreName.HOLDEMSTORE).seats;
  const stackOf = (key: string) => seats.find((seat) => seat.key === key)!.stack;
  expect(stackOf('chris') + stackOf('ogion')).toBe(2 * STARTING_BANK);
  const wallets = (): { id: string; bank?: number }[] => saved(StoreName.PROFILESTORE).profiles;
  const walletOf = (id: string) => wallets().find((profile) => profile.id === id)!.bank;
  expect(walletOf('chris')).toBe(stackOf('chris'));
  expect(walletOf('ogion')).toBe(stackOf('ogion'));

  // the same money sits down at the blackjack table
  vi.useRealTimers();
  await chooseGame('Blackjack');
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
  act(() => { vi.advanceTimersByTime(250); });
  const players = (): { key: string; bank: number }[] => Object.values(saved(StoreName.PLAYERSTORE).players);
  const bankOf = (key: string) => players().find((player) => player.key === key)!.bank;
  // each player antes the minimum from what they brought, and what the human stakes leaves their wallet at once
  expect(bankOf('chris')).toBe(stackOf('chris') - 25);
  // (a computer player may add a wager of its own before the deal)
  expect(stackOf('ogion') - bankOf('ogion')).toBeGreaterThanOrEqual(25);
  expect((stackOf('ogion') - bankOf('ogion')) % 25).toBe(0);
  expect(walletOf('chris')).toBe(bankOf('chris'));
});

it('clears the Hold\'em table with Reset Game while it is the game open', async () => {
  seedOpponent();
  saveActiveGame('holdem');
  render(<App />);
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Deal' }));
  expect(saved(StoreName.HOLDEMSTORE).handNumber).toBe(1);

  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  await settle();
  fireEvent.click(screen.getByText('Reset Game'));
  expect(saved(StoreName.HOLDEMSTORE).handNumber).toBe(0);
  expect(saved(StoreName.HOLDEMSTORE).phase).toBe('idle');
  // the players are seated again from their wallets, ready for a first deal
  expect(screen.getByRole('button', { name: 'Deal' })).toBeInTheDocument();
});
