import React from 'react';

import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';

import { MAX_OPPONENTS } from '../../characters';
import { STARTING_BANK } from '../../definitions';
import { formatCount } from '../../functions/format';
import { HAND_CATEGORIES } from './evaluate';
import { useHoldemContext } from './HoldemContext';

const useStyles = makeStyles({
  surface: {
    maxWidth: 'min(640px, 94vw)',
    width: 'min(640px, 94vw)',
  },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalM,
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXS,
  },
  list: {
    margin: 0,
    paddingInlineStart: '1.5em',
  },
});

interface IHoldemRulesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** In-app summary of the Texas Hold'em rules this table plays by */
export const HoldemRulesDialog: React.FC<IHoldemRulesDialogProps> = ({ open, onOpenChange }) => {
  const styles = useStyles();
  const { limits } = useHoldemContext().state;

  return (
    <Dialog open={open} onOpenChange={(_, data) => onOpenChange(data.open)}>
      <DialogSurface className={styles.surface}>
        <DialogBody>
          <DialogTitle>Texas Hold'em rules</DialogTitle>
          <DialogContent className={styles.content}>
            <section className={styles.section}>
              <Text as="h3" weight="semibold">The hand</Text>
              <Text as="p">
                You and up to {MAX_OPPONENTS} computer players each get two cards face down. Five community cards
                are then turned face up in the middle: three on the flop, one on the turn and one on the river.
                Your hand is the best five cards from your two and the five on the board. Faxe deals and does not play.
              </Text>
            </section>

            <section className={styles.section}>
              <Text as="h3" weight="semibold">Betting</Text>
              <ul className={styles.list}>
                <li>The two seats left of the dealer button post the blinds, ${limits.smallBlind} and ${limits.bigBlind}. The button moves one seat each hand. With two players, the button posts the small blind and acts first before the flop.</li>
                <li>This is a fixed-limit table: every bet and raise is ${limits.smallBet} before and on the flop, and ${limits.bigBet} on the turn and river.</li>
                <li>Each round of betting allows a bet and {limits.maxBets - 1} raises.</li>
                <li>On your turn you can fold, check when there is nothing to call, call, or bet or raise.</li>
              </ul>
            </section>

            <section className={styles.section}>
              <Text as="h3" weight="semibold">All-in and side pots</Text>
              <Text as="p">
                A player without enough chips can put in all they have. They can win only as much from each other
                player as they put in themselves; the rest goes to a side pot for the others. An all-in raise that
                is smaller than a full raise does not let players who have already acted raise again. A bet that
                nobody calls is returned.
              </Text>
            </section>

            <section className={styles.section}>
              <Text as="h3" weight="semibold">Showdown</Text>
              <Text as="p">
                If more than one player is left after the river, the hands are shown and the best takes the pot.
                Equal hands split it; an odd dollar goes to the first winner left of the button. From best to
                worst, the hands are:
              </Text>
              <ol className={styles.list}>
                {[...HAND_CATEGORIES].reverse().map((category) => <li key={category}>{category}</li>)}
              </ol>
            </section>

            <section className={styles.section}>
              <Text as="h3" weight="semibold">Your money</Text>
              <Text as="p">
                Each player has one wallet for every game in the casino: what you win or lose here goes with you
                to the blackjack table. If you cannot cover the big blind, the house stakes you a fresh
                ${formatCount(STARTING_BANK)}. A computer player who runs out of chips leaves to work and comes
                back when they have earned enough.
              </Text>
            </section>

            <section className={styles.section}>
              <Text as="h3" weight="semibold">Keyboard</Text>
              <Text as="p">
                F folds, C checks or calls, B or R bets or raises, and Enter or N deals the next hand.
              </Text>
            </section>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={() => onOpenChange(false)}>OK</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};
