import React from 'react';

import { Badge, Button, Spinner, Text, Tooltip, makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import { History20Regular } from '@fluentui/react-icons';

import { CardContainer } from '../../components/CardContainer';
import { CharacterPortrait } from '../../components/CharacterPortrait';
import '../../components/Table.css';
import { usePlayersDialog, useProfileContext } from '../../context';
import { STARTING_BANK } from '../../definitions';
import { parseCard } from '../../functions/cards';
import { formatCount, formatNet } from '../../functions/format';
import { PlayingCardKey } from '../../types';
import { canDeal, canPlay, holdemOptions, potTotal } from './engine';
import { evaluateHand } from './evaluate';
import { useHoldemContext } from './HoldemContext';
import { HoldemSeat, HoldemState, HoldemStreet } from './types';
import './holdem.css';

/** How long a computer player takes over its move, in milliseconds */
export const HOLDEM_BOT_DELAY_MS = 900;

const STREET_NAMES: Record<HoldemStreet, string> = { preflop: 'Before the flop', flop: 'Flop', turn: 'Turn', river: 'River' };

const useStyles = makeStyles({
  board: {
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
    boxShadow: tokens.shadow16,
  },
  seat: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: tokens.shadow4,
  },
  seatTurn: {
    border: `1px solid ${tokens.colorBrandStroke1}`,
    boxShadow: `${tokens.shadow8}, 0 0 0 2px ${tokens.colorBrandStroke1}`,
  },
  seatWinner: {
    border: `1px solid ${tokens.colorPaletteGreenBorder2}`,
    boxShadow: `${tokens.shadow8}, 0 0 0 2px ${tokens.colorPaletteGreenBorder2}`,
  },
  name: {
    fontSize: tokens.fontSizeBase400,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: tokens.lineHeightBase400,
  },
  muted: {
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase200,
  },
  gain: { color: tokens.colorPaletteGreenForeground1, fontWeight: tokens.fontWeightSemibold },
  loss: { color: tokens.colorPaletteRedForeground1, fontWeight: tokens.fontWeightSemibold },
  slot: {
    border: `1px dashed ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  potBadge: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    height: 'auto',
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: tokens.colorBrandBackground2,
    color: tokens.colorBrandForeground2,
    fontSize: tokens.fontSizeBase400,
    lineHeight: tokens.lineHeightBase400,
    whiteSpace: 'nowrap',
  },
  dock: {
    backgroundColor: tokens.colorNeutralBackground2,
    borderTop: `${tokens.strokeWidthThin} solid ${tokens.colorNeutralStroke2}`,
  },
  dockStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    color: tokens.colorNeutralForeground3,
  },
  history: {
    backgroundColor: tokens.colorNeutralBackground1,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
  },
});

/** A row of cards; a face-down card shows only its back, so its face is not in the page at all */
const Cards: React.FC<{
  cards: readonly PlayingCardKey[];
  size: 'small' | 'large' | 'board';
  isFaceDown?: boolean;
  winning?: readonly PlayingCardKey[];
  label: string;
}> = ({ cards, size, isFaceDown, winning, label }) => (
  <span className={`holdem-cards is-${size}`} role="group" aria-label={label}>
    {cards.map((key, index) => (
      <span key={key} className={mergeClasses('holdem-card', winning?.includes(key) && 'is-winning')}>
        <CardContainer {...parseCard(key)} key={key} id={key} index={index} isBackFacing={isFaceDown} isDescVisible={false} />
      </span>
    ))}
  </span>
);

interface IHoldemSeatViewProps {
  seat: HoldemSeat;
  state: HoldemState;
  isHero?: boolean;
  winning?: readonly PlayingCardKey[];
}

/** One seat: who it is, what they have, their cards, and how the hand is going for them */
const HoldemSeatView: React.FC<IHoldemSeatViewProps> = ({ seat, state, isHero, winning }) => {
  const styles = useStyles();
  const isPlaying = state.phase === 'playing';
  const isTurn = isPlaying && state.toAct === seat.key;
  const hasCards = seat.isDealtIn && seat.hole.length === 2 && state.phase !== 'idle';
  // a hand is shown to its owner, and to everyone when it reaches the showdown
  const isShown = isHero || (state.phase === 'complete' && state.isShowdown && !seat.hasFolded);
  const result = state.phase === 'complete' ? seat.result : undefined;
  const canSeatPlay = canPlay(seat, state.limits);
  // the button and the blinds are marked on the seats that hold them in this hand
  const hasMarks = state.phase !== 'idle' && seat.isDealtIn;

  const status = seat.away ? `Away: ${seat.away}`
    : !hasCards && !canSeatPlay ? 'Out of chips'
    : hasCards ? seat.lastAction
    : undefined;
  // while the hand is live, the seat's own cards are named so a new player can follow
  const handName = hasCards && isShown && !seat.hasFolded
    ? result?.handName ?? (isHero ? evaluateHand([...seat.hole, ...state.board]).name : undefined)
    : undefined;

  return (
    <div
      className={mergeClasses(
        'holdem-seat',
        styles.seat,
        isHero && 'is-hero',
        isTurn && styles.seatTurn,
        result?.isWinner && styles.seatWinner,
        (seat.hasFolded && hasCards) || seat.away || (!hasCards && !canSeatPlay) ? 'is-out' : undefined,
      )}
      data-seat-key={seat.key}
      data-turn={isTurn || undefined}
    >
      <div className="holdem-seat-identity">
        <CharacterPortrait id={seat.key} name={seat.title} size={isHero ? 'md' : 'sm'} decorative />
        <div className="holdem-seat-text">
          <span className={mergeClasses('holdem-seat-name', styles.name)}>{seat.title}</span>
          <span className="holdem-seat-stack">{`$${formatCount(seat.stack)}`}</span>
        </div>
      </div>

      {hasCards && (
        <Cards
          cards={seat.hole}
          size={isHero ? 'large' : 'small'}
          isFaceDown={!isShown}
          winning={result?.isWinner ? winning : undefined}
          label={isShown ? `${seat.title}'s cards` : `${seat.title}'s cards, face down`}
        />
      )}

      <div className="holdem-seat-status">
        {hasMarks && state.buttonKey === seat.key && (
          <Badge size="small" appearance="filled" color="brand" title="Dealer button" aria-label="Dealer button">D</Badge>
        )}
        {hasMarks && state.smallBlindKey === seat.key && (
          <Badge size="small" appearance="tint" color="informative" title="Small blind" aria-label="Small blind">SB</Badge>
        )}
        {hasMarks && state.bigBlindKey === seat.key && (
          <Badge size="small" appearance="tint" color="informative" title="Big blind" aria-label="Big blind">BB</Badge>
        )}
        {isTurn && seat.isNPC && <Spinner size="extra-tiny" label="Thinking" labelPosition="after" />}
        {isTurn && !seat.isNPC && <Badge size="small" appearance="filled" color="brand">Your turn</Badge>}
        {!isTurn && status && (
          <Badge size="small" appearance="tint" color={seat.hasFolded || seat.away || !canSeatPlay ? 'subtle' : seat.isAllIn ? 'danger' : 'informative'}>{status}</Badge>
        )}
        {isPlaying && seat.streetBet > 0 && <span className="holdem-seat-bet">{`In for $${formatCount(seat.streetBet)}`}</span>}
        {result && result.net !== 0 && (
          <span className={result.net > 0 ? styles.gain : styles.loss}>{formatNet(result.net)}</span>
        )}
      </div>
      {handName && <span className={mergeClasses('holdem-seat-hand', styles.muted)}>{handName}</span>}
    </div>
  );
};

/** The hand history, grouped by hand with the latest first, in a drawer under the board */
const HoldemHistory: React.FC<{ state: HoldemState; isOpen: boolean }> = ({ state, isOpen }) => {
  const styles = useStyles();
  const hands = React.useMemo(() => {
    const groups = new Map<number, string[]>();
    for (const entry of state.log) {
      const lines = groups.get(entry.hand) ?? [];
      lines.push(entry.text);
      groups.set(entry.hand, lines);
    }
    return [...groups.entries()].reverse();
  }, [state.log]);

  return (
    <div id="HoldemHistoryRoot" className={mergeClasses('activity-drawer', isOpen && 'is-open')} aria-hidden={!isOpen}>
      <div className="activity-drawer-clip">
        <section className={mergeClasses('activity-log', styles.history)} aria-label="Hand history">
          <Text as="h2" size={400} weight="semibold">Hand history</Text>
          <div className="activity-log-content holdem-history">
            {hands.length === 0 && <Text className={styles.muted}>No hands played yet.</Text>}
            {hands.map(([hand, lines]) => (
              <section key={hand} aria-label={hand > 0 ? `Hand ${hand}` : 'Before the first hand'}>
                <Text as="h3" size={300} weight="semibold">{hand > 0 ? `Hand ${hand}` : 'Before the first hand'}</Text>
                <ol className="holdem-history-lines">
                  {lines.map((line, index) => <li key={index}>{line}</li>)}
                </ol>
              </section>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

export interface IHoldemTableProps {
  /** how long a computer player takes over its move; tests shorten it */
  botDelayMs?: number;
}

/**
 * The Texas Hold'em table. The opponents sit along the top, the community cards and the
 * result of the hand are in the middle, and the human's seat is at the bottom. The dock
 * holds the pot, the human's moves (or who is playing), and the button for the hand
 * history, a drawer under the board. On a narrow board the moves take a row of their own,
 * so every button stays in reach of a thumb.
 */
export const HoldemTable: React.FC<IHoldemTableProps> = ({ botDelayMs = HOLDEM_BOT_DELAY_MS }) => {
  const styles = useStyles();
  const { state, dispatch } = useHoldemContext();
  const { profileDispatch } = useProfileContext();
  const openPlayers = usePlayersDialog();
  const [isHistoryOpen, setHistoryOpen] = React.useState(false);

  const hero = state.seats.find((seat) => !seat.isNPC);
  const opponents = state.seats.filter((seat) => seat.isNPC);
  const toAct = state.seats.find((seat) => seat.key === state.toAct);
  const isPlaying = state.phase === 'playing';
  const options = hero ? holdemOptions(state, hero.key) : undefined;
  const lastEntry = state.log[state.log.length - 1];

  // Computer players take their turns on a timer, so each move can be followed
  const lastEntryId = lastEntry?.id;
  const isComputerTurn = isPlaying && !!toAct?.isNPC;
  React.useEffect(() => {
    if (!isComputerTurn) return;
    const timer = window.setTimeout(() => dispatch({ type: 'auto' }), botDelayMs);
    return () => window.clearTimeout(timer);
  }, [isComputerTurn, state.toAct, lastEntryId, botDelayMs, dispatch]);

  const isHeroBroke = !!hero && !canPlay(hero, state.limits);
  const canDealNow = canDeal(state) && !!hero && !isHeroBroke && (state.phase === 'idle' || state.isWalletSettled);
  const deal = () => dispatch({ type: 'deal' });
  const buyIn = () => {
    if (!hero) return;
    profileDispatch({ type: 'syncStats', banks: { [hero.key]: STARTING_BANK } });
    dispatch({ type: 'note', notes: [`${hero.title} buys back in for $${formatCount(STARTING_BANK)}`] });
  };
  const move = (choice: 'fold' | 'check' | 'call' | 'bet' | 'raise') => {
    if (hero) dispatch({ type: 'move', key: hero.key, move: choice });
  };

  // Keyboard: F folds, C checks or calls, B or R bets or raises, Enter or N deals the next hand
  const onKeyDownRef = React.useRef<(event: KeyboardEvent) => void>(() => { });
  React.useLayoutEffect(() => {
    onKeyDownRef.current = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable
        || target.matches('input, textarea, select, [role="textbox"]')
        || (event.key === 'Enter' && target.closest('button, [role="button"]'))
      )) return;

      const key = event.key.toLowerCase();
      const action = options && key === 'f' && options.canFold ? () => move('fold')
        : options && key === 'c' ? () => move(options.canCheck ? 'check' : 'call')
        : options && (key === 'b' || key === 'r') && options.canRaise ? () => move(options.raiseMove)
        : !isPlaying && (key === 'enter' || key === 'n') && canDealNow ? deal
        : undefined;
      if (!action) return;
      event.preventDefault();
      action();
    };
  });
  React.useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // the cards of the winning hand are picked out on the board and in the winner's seat
  const winner = state.phase === 'complete' && state.isShowdown
    ? state.seats.find((seat) => seat.key === state.pots[0]?.winners[0])
    : undefined;
  const winning = winner?.result?.best;

  const pot = potTotal(state);
  const street = state.phase === 'idle' ? 'Waiting to deal' : state.phase === 'complete' ? 'Hand over' : STREET_NAMES[state.street];
  const { limits } = state;
  const stakes = `Limit $${limits.smallBet}/$${limits.bigBet} · Blinds $${limits.smallBlind}/$${limits.bigBlind}`;

  let actions: React.ReactNode;
  if (isPlaying && options) {
    actions = (
      <div className="holdem-actions" role="group" aria-label="Your move">
        <Tooltip content="Fold (F)" relationship="description">
          <Button size="large" disabled={!options.canFold} onClick={() => move('fold')}>Fold</Button>
        </Tooltip>
        <Tooltip content={options.canCheck ? 'Check (C)' : 'Call (C)'} relationship="description">
          <Button size="large" appearance={options.canRaise ? 'secondary' : 'primary'} onClick={() => move(options.canCheck ? 'check' : 'call')}>
            {options.canCheck ? 'Check' : `Call $${formatCount(options.callAmount)}${options.isCallAllIn ? ' all-in' : ''}`}
          </Button>
        </Tooltip>
        {options.canRaise && (
          <Tooltip content={options.raiseMove === 'bet' ? 'Bet (B)' : 'Raise (R)'} relationship="description">
            <Button size="large" appearance="primary" onClick={() => move(options.raiseMove)}>
              {`${options.raiseMove === 'bet' ? 'Bet' : 'Raise to'} $${formatCount(options.raiseTo)}${options.isRaiseAllIn ? ' all-in' : ''}`}
            </Button>
          </Tooltip>
        )}
      </div>
    );
  } else if (isPlaying) {
    actions = (
      <Text className={mergeClasses('table-dock-status', styles.dockStatus)}>
        <Spinner size="tiny" aria-hidden="true" />
        {toAct ? `${toAct.title} is playing` : 'Dealing'}
      </Text>
    );
  } else if (isHeroBroke) {
    actions = (
      <div className="holdem-actions">
        <Tooltip content="The house stakes you again when you cannot cover the big blind" relationship="description">
          <Button size="large" appearance="primary" onClick={buyIn}>{`Buy back in for $${formatCount(STARTING_BANK)}`}</Button>
        </Tooltip>
      </div>
    );
  } else if (canDealNow) {
    actions = (
      <div className="holdem-actions">
        <Tooltip content="Deal the next hand (Enter or N)" relationship="description">
          <Button size="large" appearance="primary" onClick={deal}>{state.handNumber === 0 ? 'Deal' : 'Next hand'}</Button>
        </Tooltip>
        <Button size="large" onClick={openPlayers}>Players</Button>
      </div>
    );
  } else {
    actions = (
      <div className="holdem-actions">
        <Button size="large" appearance="primary" onClick={openPlayers}>Choose players</Button>
      </div>
    );
  }

  const needsOpponent = !isPlaying && !isHeroBroke && !canDealNow;

  return (
    <div className="table-shell">
      <main
        className={mergeClasses('table-board', 'holdem-board', styles.board)}
        style={{ borderRadius: isHistoryOpen ? `${tokens.borderRadiusLarge} ${tokens.borderRadiusLarge} 0 0` : tokens.borderRadiusLarge }}
        aria-label="Texas Hold'em table"
      >
        <div className="holdem-field">
          <Text as="p" className={mergeClasses('holdem-stakes', styles.muted)}>
            {`${state.handNumber > 0 ? `Hand ${state.handNumber} · ` : ''}${street} · ${stakes}`}
          </Text>

          {opponents.length > 0 && (
            <div className="holdem-opponents" role="group" aria-label="Opponents">
              {opponents.map((seat) => <HoldemSeatView key={seat.key} seat={seat} state={state} winning={winning} />)}
            </div>
          )}

          <section className="holdem-community" aria-label="Community cards">
            <div className="holdem-cards is-board">
              {Array.from({ length: 5 }, (_, index) => {
                const key = state.phase === 'idle' ? undefined : state.board[index];
                return key ? (
                  <span key={key} className={mergeClasses('holdem-card', winning?.includes(key) && 'is-winning')}>
                    <CardContainer {...parseCard(key)} key={key} id={key} index={0} isDescVisible={false} />
                  </span>
                ) : (
                  <span key={`slot-${index}`} className={mergeClasses('holdem-slot', styles.slot)} aria-hidden="true" />
                );
              })}
            </div>
            <div className="holdem-result" role="status">
              {state.phase === 'complete' && state.summary.map((line) => <Text key={line} as="p" weight="semibold">{line}</Text>)}
              {needsOpponent && (
                <Text as="p">Hold'em needs at least one opponent with chips. Choose who sits at the table.</Text>
              )}
              {isHeroBroke && !isPlaying && (
                <Text as="p">You cannot cover the big blind. Buy back in to keep playing.</Text>
              )}
            </div>
          </section>

          {hero && (
            <div className="holdem-hero">
              <HoldemSeatView seat={hero} state={state} isHero winning={winning} />
            </div>
          )}
        </div>

        <div className={mergeClasses('table-dock', 'holdem-dock', styles.dock)}>
          <div className="table-pot">
            <Badge size="extra-large" appearance="tint" color="brand" shape="rounded" className={mergeClasses(styles.potBadge, 'table-pot-badge')}>
              <span className="table-pot-icon" aria-hidden="true">💰</span>
              <span>{`Pot: $${formatCount(state.phase === 'idle' ? 0 : pot)}`}</span>
            </Badge>
          </div>
          <div className="table-dock-actions">{actions}</div>
          <Tooltip content="Hand history" relationship="label">
            <Button
              className="activity-log-toggle"
              appearance={isHistoryOpen ? 'primary' : 'secondary'}
              shape="circular"
              icon={<History20Regular />}
              aria-expanded={isHistoryOpen}
              aria-controls="HoldemHistoryRoot"
              onClick={() => setHistoryOpen((open) => !open)}
            />
          </Tooltip>
        </div>
        {/* each move is read out as it happens */}
        <span className="visually-hidden" role="log" aria-live="polite">{lastEntry?.text ?? ''}</span>
      </main>
      <HoldemHistory state={state} isOpen={isHistoryOpen} />
    </div>
  );
};
