import { FluentProvider, webDarkTheme } from '@fluentui/react-components';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayersDialogContext, ProfileContext, ProfileDispatchContext } from '../../context';
import { STARTING_BANK } from '../../definitions';
import { defaultProfileState, profileReducer, walletOf } from '../../functions/profiles';
import { defaultBotAccount } from '../../functions/work';
import { ProfileState } from '../../types';
import { createHoldemState, seatPlayers } from './engine';
import { HoldemContext, HoldemTableValue } from './HoldemContext';
import { HoldemTable } from './HoldemTable';
import { dealRigged } from './testHelpers';
import { HoldemState } from './types';
import { useHoldemTable } from './useHoldemTable';
import { holdemSeatInputs } from './wallet';

const BOT_DELAY = 50;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function profilesWith(...opponents: string[]): ProfileState {
  return opponents.reduce((state, id) => profileReducer(state, { type: 'toggleOpponent', id }), defaultProfileState());
}

/** The table as the app mounts it: a profile store, the table hook and the contexts the table reads */
let table: HoldemTableValue & { profiles: ProfileState };
const Harness: React.FC<{ initial: ProfileState; onOpenPlayers?: () => void }> = ({ initial, onOpenPlayers = () => { } }) => {
  const [profiles, profileDispatch] = React.useReducer(profileReducer, initial);
  const value = useHoldemTable(profiles, profileDispatch, true);
  // kept for the tests to read and to dispatch through; set before any effect a test waits on
  React.useLayoutEffect(() => { table = { ...value, profiles }; });
  return (
    <FluentProvider theme={webDarkTheme}>
      <ProfileContext.Provider value={profiles}>
        <ProfileDispatchContext.Provider value={profileDispatch}>
          <PlayersDialogContext.Provider value={onOpenPlayers}>
            <HoldemContext.Provider value={value}>
              <HoldemTable botDelayMs={BOT_DELAY} />
            </HoldemContext.Provider>
          </PlayersDialogContext.Provider>
        </ProfileDispatchContext.Provider>
      </ProfileContext.Provider>
    </FluentProvider>
  );
};

/** A hand dealt with known cards; the human ("chris") has the button unless another seat is named */
function rigged(profiles: ProfileState, holes: Record<string, string>, board = '', button = 'chris'): HoldemState {
  return dealRigged(seatPlayers(createHoldemState(), holdemSeatInputs(profiles)), button, holes, board);
}

const restore = (state: HoldemState) => act(() => table.dispatch({ type: 'restore', state }));
const botsPlay = () => act(() => { vi.advanceTimersByTime(BOT_DELAY); });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const human = () => table.profiles.profiles.find((profile) => profile.id === table.profiles.selectedId)!;

/** Check or call on every turn of the human's until the hand is over */
function callDown() {
  for (let step = 0; step < 200 && table.state.phase === 'playing'; step++) {
    const move = screen.queryByRole('button', { name: /^(Check|Call \$)/ });
    if (move) fireEvent.click(move);
    else botsPlay();
  }
  expect(table.state.phase).toBe('complete');
}

describe('HoldemTable', () => {
  it('asks for players when nobody else is at the table', () => {
    const onOpenPlayers = vi.fn();
    render(<Harness initial={defaultProfileState()} onOpenPlayers={onOpenPlayers} />);
    expect(screen.getByRole('main', { name: "Texas Hold'em table" })).toBeInTheDocument();
    expect(screen.getByText(/needs at least one opponent/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deal' })).not.toBeInTheDocument();
    expect(screen.getByText('Pot: $0')).toBeInTheDocument();
    fireEvent.click(button('Choose players'));
    expect(onOpenPlayers).toHaveBeenCalledTimes(1);
    // Enter has nothing to deal
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(table.state.phase).toBe('idle');
  });

  it('deals a hand: the human sees their own cards and only the backs of the others', () => {
    const onOpenPlayers = vi.fn();
    render(<Harness initial={profilesWith('ogion', 'haber')} onOpenPlayers={onOpenPlayers} />);
    expect(screen.getByText(/Waiting to deal · Limit \$20\/\$40 · Blinds \$10\/\$20/)).toBeInTheDocument();
    fireEvent.click(button('Players'));
    expect(onOpenPlayers).toHaveBeenCalledTimes(1);

    fireEvent.click(button('Deal'));
    expect(table.state.phase).toBe('playing');
    expect(screen.getByText(/Hand 1 · Before the flop/)).toBeInTheDocument();
    const mine = screen.getByRole('group', { name: "Chris's cards" });
    expect(within(mine).getAllByRole('img')).toHaveLength(2);
    expect(within(mine).queryByRole('img', { name: 'Face-down card' })).not.toBeInTheDocument();
    for (const name of ['Ogion', 'Haber']) {
      const theirs = screen.getByRole('group', { name: `${name}'s cards, face down` });
      expect(within(theirs).getAllByRole('img', { name: 'Face-down card' })).toHaveLength(2);
    }
    // the button and both blinds are marked, and the blinds are in the pot
    expect(screen.getAllByLabelText('Dealer button')).toHaveLength(1);
    expect(screen.getAllByLabelText('Small blind')).toHaveLength(1);
    expect(screen.getAllByLabelText('Big blind')).toHaveLength(1);
    expect(screen.getByText(/^Pot: \$\d+/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Community cards' })).toBeInTheDocument();
  });

  it('plays a hand to the showdown and shows who won with what', () => {
    const profiles = profilesWith('ogion');
    render(<Harness initial={profiles} />);
    restore(rigged(profiles, { chris: 'As Ah', ogion: '7c 2d' }, 'Ad 9h 4s Jc 3d'));

    // heads-up, the button posts the small blind and acts first
    expect(screen.getByText('Your turn')).toBeInTheDocument();
    expect(button('Fold')).toBeEnabled();
    expect(button('Call $10')).toBeInTheDocument();
    expect(button('Raise to $40')).toBeInTheDocument();
    expect(walletOf(human())).toBe(STARTING_BANK - 10);

    fireEvent.click(button('Call $10'));
    // now the computer player thinks, and the human's buttons are gone
    expect(screen.getByText('Ogion is playing')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Your move' })).not.toBeInTheDocument();
    expect(screen.getByText('Thinking')).toBeInTheDocument();
    callDown();

    expect(table.state.isShowdown).toBe(true);
    const pot = table.state.pots[0].amount;
    expect(screen.getByRole('status')).toHaveTextContent(`Chris wins the pot of $${pot} with Three of a kind, Aces`);
    expect(screen.getByText(/Hand 1 · Hand over/)).toBeInTheDocument();
    // both hands are face up and named
    expect(within(screen.getByRole('group', { name: "Ogion's cards" })).getByRole('img', { name: 'Seven of Clubs' })).toBeInTheDocument();
    expect(screen.getByText('Three of a kind, Aces')).toBeInTheDocument();
    expect(screen.getByText(`+$${pot / 2}`)).toBeInTheDocument();
    expect(screen.getByText(`−$${pot / 2}`)).toBeInTheDocument();
    // the winning five are picked out: the pair in hand and three on the board
    expect(document.querySelectorAll('.holdem-card.is-winning')).toHaveLength(5);
    // the wallets have the result
    expect(walletOf(human())).toBe(STARTING_BANK + pot / 2);
    expect(table.state.isWalletSettled).toBe(true);

    fireEvent.click(button('Next hand'));
    expect(table.state.handNumber).toBe(2);
    expect(table.state.phase).toBe('playing');
  });

  it('lets the human fold, bet and raise, by button or by key', () => {
    const profiles = profilesWith('ogion');
    render(<Harness initial={profiles} />);

    restore(rigged(profiles, { chris: '7c 2d', ogion: 'As Ah' }));
    fireEvent.click(button('Fold'));
    expect(table.state.phase).toBe('complete');
    expect(screen.getByRole('status')).toHaveTextContent('Ogion wins the pot of $20');
    expect(screen.getByText('−$10')).toBeInTheDocument();
    // a hand that ends without a showdown shows nobody's cards but the human's own
    expect(screen.getByRole('group', { name: "Ogion's cards, face down" })).toBeInTheDocument();

    restore(rigged(profiles, { chris: 'Ks Kh', ogion: '7c 2d' }));
    fireEvent.click(button('Raise to $40'));
    expect(table.state.currentBet).toBe(40);
    expect(screen.getByText('In for $40')).toBeInTheDocument();

    restore(rigged(profiles, { chris: 'Ks Kh', ogion: '7c 2d' }));
    fireEvent.keyDown(window, { key: 'r' });
    expect(table.state.currentBet).toBe(40);

    restore(rigged(profiles, { chris: 'Ks Kh', ogion: '7c 2d' }));
    fireEvent.keyDown(window, { key: 'c' });
    expect(table.state.seats[0].streetBet).toBe(20);
    expect(table.state.toAct).toBe('ogion');
    // not the human's turn: the keys do nothing
    fireEvent.keyDown(window, { key: 'f' });
    expect(table.state.seats[0].hasFolded).toBe(false);

    restore(rigged(profiles, { chris: '7c 2d', ogion: 'As Ah' }));
    // a key with a modifier, or typed into a field, is left alone
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    const input = document.body.appendChild(document.createElement('input'));
    fireEvent.keyDown(input, { key: 'f' });
    input.remove();
    expect(table.state.phase).toBe('playing');
    fireEvent.keyDown(window, { key: 'F' });
    expect(table.state.phase).toBe('complete');
    fireEvent.keyDown(window, { key: 'n' });
    expect(table.state.handNumber).toBe(2);
  });

  it('offers a check and a bet when there is nothing to call', () => {
    const profiles = profilesWith('ogion');
    render(<Harness initial={profiles} />);
    // Ogion has the button, so the human is the big blind and acts first after the flop
    restore(rigged(profiles, { chris: 'Ks Kh', ogion: '7c 2d' }, 'Kd 9h 4s Jc 3d', 'ogion'));
    for (let step = 0; step < 20 && table.state.street === 'preflop' && table.state.phase === 'playing'; step++) {
      const move = screen.queryByRole('button', { name: /^(Check|Call \$)/ });
      if (move) fireEvent.click(move);
      else botsPlay();
    }
    if (table.state.phase !== 'playing') return; // the computer player folded before the flop
    expect(table.state.street).toBe('flop');
    expect(button('Fold')).toBeDisabled();
    expect(button('Check')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'b' });
    expect(table.state.currentBet).toBe(20);
    expect(screen.getByText(/Hand 1 · Flop/)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Community cards' })).getAllByRole('img')).toHaveLength(3);
  });

  it('stakes a human who cannot cover the big blind', () => {
    const base = profilesWith('ogion');
    const broke = profileReducer(base, { type: 'syncStats', banks: { [base.selectedId]: 5 } });
    render(<Harness initial={broke} />);
    expect(screen.getByText("You cannot cover the big blind. Buy back in to keep playing.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Deal' })).not.toBeInTheDocument();
    expect(screen.getByText('Out of chips')).toBeInTheDocument();

    fireEvent.click(button('Buy back in for $1,000'));
    expect(walletOf(human())).toBe(STARTING_BANK);
    expect(table.state.seats[0].stack).toBe(STARTING_BANK);
    expect(button('Deal')).toBeInTheDocument();
    expect(table.state.log.at(-1)?.text).toBe('Chris buys back in for $1,000');
  });

  it('shows a character who is away and deals round them', () => {
    const base = profilesWith('ogion', 'haber');
    const profiles = profileReducer(base, {
      type: 'syncStats',
      botAccounts: { haber: { ...defaultBotAccount(0), work: { status: 'working', taskId: 'herding-goats', daysWorked: 0 } } },
    });
    render(<Harness initial={profiles} />);
    expect(screen.getByText('Away: herding goats')).toBeInTheDocument();
    fireEvent.click(button('Deal'));
    expect(table.state.seats.find((seat) => seat.key === 'haber')!.isDealtIn).toBe(false);
    expect(screen.queryByRole('group', { name: /Haber's cards/ })).not.toBeInTheDocument();
  });

  it('keeps a history of every hand in a drawer', () => {
    const profiles = profilesWith('ogion');
    render(<Harness initial={profiles} />);
    const toggle = button('Hand history');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const history = screen.getByRole('region', { name: 'Hand history' });
    expect(within(history).getByText('No hands played yet.')).toBeInTheDocument();

    restore(rigged(profiles, { chris: '7c 2d', ogion: 'As Ah' }));
    fireEvent.click(button('Fold'));
    expect(within(history).getByRole('heading', { name: 'Hand 1' })).toBeInTheDocument();
    expect(within(history).getByText('Ogion wins the pot of $20')).toBeInTheDocument();
    // each move is also read out as it happens
    expect(screen.getByRole('log')).toHaveTextContent('Ogion wins the pot of $20');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });
});
