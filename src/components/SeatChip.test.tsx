import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { playerDefaults } from '../definitions';
import { handValue } from '../functions';
import { IPlayer } from '../interfaces';
import { PlayerHand } from '../types';
import { SeatChip } from './SeatChip';

const chris: IPlayer = { ...playerDefaults, key: 'chris', title: 'Chris', bank: 975 };

describe('SeatChip', () => {
  it('shows the name, bank and status tag', () => {
    const { container } = render(<SeatChip player={chris} status={{ text: 'Standing', color: 'subtle', appearance: 'tint' }} />);
    expect(container).toHaveTextContent('Chris ($975)');
    expect(container).toHaveTextContent('Standing');
  });

  it('is not in focus unless a result is being told for its seat', () => {
    const { container } = render(<SeatChip player={chris} />);
    expect(container.querySelector('.seat-chip')).not.toHaveAttribute('data-focus');
  });

  it.each(['success', 'danger', 'info'] as const)('is in focus with the %s tone of its result', (tone) => {
    const { container } = render(<SeatChip player={chris} focus={tone} />);
    const chip = container.querySelector<HTMLElement>('.seat-chip');
    expect(chip).toHaveAttribute('data-focus', tone);
    // the ring takes the result's color through a custom property
    expect(chip?.style.getPropertyValue('--seat-chip-focus')).not.toBe('');
  });

  it('keeps the floating delay beside the focus ring', () => {
    const { container } = render(<SeatChip player={chris} floating index={2} focus="success" />);
    const chip = container.querySelector<HTMLElement>('.seat-chip');
    expect(chip?.style.animationDelay).toBe('900ms');
    expect(chip?.style.getPropertyValue('--seat-chip-focus')).not.toBe('');
  });

  it('renders all split hands and combined totals when a seat has split (#224)', () => {
    const splitRoot: PlayerHand = {
      cards: ['Spade_8', 'Heart_10'],
      handValue: handValue(['Spade_8', 'Heart_10']),
      isSplit: true,
      splitHands: [{
        cards: ['Club_8', 'Diamond_13', 'Heart_4'],
        handValue: handValue(['Club_8', 'Diamond_13', 'Heart_4']),
        isSplit: true,
      }],
    };
    const { container } = render(<SeatChip player={chris} hand={splitRoot} showTotal />);
    expect(container).toHaveTextContent('Totals 18 · 22');
    expect(screen.getByRole('region', { name: "Chris's hand 1" }).querySelectorAll('.playing-card')).toHaveLength(2);
    expect(screen.getByRole('region', { name: "Chris's hand 2" }).querySelectorAll('.playing-card')).toHaveLength(3);
  });
});
