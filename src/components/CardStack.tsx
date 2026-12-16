// React
import React from 'react';

import { Text } from '@fluentui/react-components';

/* custom stuff */
import { CardContainer } from '.';
import { useGameStatus, useSettingContext } from '../context';
import { GameStatus } from '../enums';
import { ICardStackProps } from '../interfaces';
import { handValue, isDealer, isHoleCardHidden, parseCard } from '../functions';


/**
 * A visual component that displays PlayingCards
 * @param props 
 * @returns 
 */
interface ICardStackViewProps extends ICardStackProps {
  gameStatus?: GameStatus;
}

const CardStackView: React.FC<ICardStackViewProps> = ({
  cards,
  hidden,
  isSelectable,
  player,
  variant = 'seat',
  label,
  gameStatus = GameStatus.Init,
}) => {
  const isMini = variant === 'mini';

  // Context props
  const { settings } = useSettingContext();
  // only the dealer's first card, the hole card, is dealt face down; players' cards are face up
  const hasHoleCard = isDealer(player);
  const isHoleHidden = isHoleCardHidden(player, settings.isDealerHandVisible, gameStatus);

  // Computed values
  const handValues = handValue(cards);

  // Create CardContainers to display cards
  const cardElements = cards.map((cardKey, index) =>
    <CardContainer
      {...parseCard(cardKey)}
      key={`cardContainer-${cardKey}-${index}`}
      id={cardKey}
      index={index}
      isSelectable={isSelectable}
      isBackFacing={index === 0 && isHoleHidden}
      isFlippable={index === 0 && hasHoleCard}
      isDescVisible={settings.isCardDescVisible}
    />
  );

  /* Hand Value (if it's a player deck) */
  const handValueString = (handValues.aceAsEleven === handValues.aceAsOne) ?
    `Hand Value: ${handValues.highest}` :
    `Hand Value: ${handValues.aceAsOne} / ${handValues.aceAsEleven}`;
  const canRevealTotal = !isHoleHidden;
  const showHandValue = settings.isHandValueVisible && !hasHoleCard;

  return hidden ? null : (
    <section aria-label={label ?? `${player.title}'s hand`} style={{ alignItems: 'center', display: 'flex', flexDirection: 'column', gap: 8, maxWidth: '100%', width: !isMini ? '100%' : undefined }}>
      {!isMini && canRevealTotal && (
        showHandValue
          ? <Text size={400}>{handValueString}</Text>
          : <span className="visually-hidden">{handValueString}</span>
      )}
      <div className={isMini ? 'card-row is-mini' : 'card-row'} style={{ '--card-count': Math.max(cards.length, 1) } as React.CSSProperties}>{cardElements}</div>
    </section>
  );
};

const DealerCardStack: React.FC<ICardStackProps> = (props) => {
  const gameStatus = useGameStatus();
  return <CardStackView {...props} gameStatus={gameStatus} />;
};

/**
 * A visual component that displays PlayingCards. Only the dealer subscribes to
 * GameStatusContext (for hole-card visibility), so player hands avoid re-rendering
 * on game-phase transitions.
 */
export const CardStack: React.FC<ICardStackProps> = React.memo((props) =>
  isDealer(props.player) ? <DealerCardStack {...props} /> : <CardStackView {...props} />
);
