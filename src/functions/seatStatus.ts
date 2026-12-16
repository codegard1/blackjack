import { GameStatus } from "../enums";
import { IPlayer } from "../interfaces";
import { PlayerHand, SeatStatus } from "../types";
import { isDealer } from "./round";
import { getWorkTask } from "./work";

/** True once every hand in the round has a result */
export function isRoundOver(gameStatus: GameStatus): boolean {
  return gameStatus === GameStatus.RoundOver || gameStatus === GameStatus.GameOver;
}

/**
 * True while the dealer's first card is face down: from the deal until the round
 * ends, unless the Show Dealer Hand setting turns it up sooner. Only the dealer
 * has a hole card, so this is false for every other seat.
 */
export function isHoleCardHidden(player: IPlayer | undefined, isDealerHandVisible: boolean, gameStatus: GameStatus): boolean {
  return isDealer(player) && !isDealerHandVisible && !isRoundOver(gameStatus);
}

const STATUS_BLACKJACK: SeatStatus = { text: '✨ Blackjack', color: 'success', appearance: 'tint' };
const STATUS_READY_TO_RETURN: SeatStatus = { text: 'Ready to return', color: 'informative', appearance: 'tint' };
const STATUS_SITTING_OUT: SeatStatus = { text: 'Sitting out', color: 'subtle', appearance: 'tint' };
const STATUS_WINNER: SeatStatus = { text: '🏆 Winner', color: 'success', appearance: 'tint' };
const STATUS_BUSTED: SeatStatus = { text: '💥 Busted', color: 'danger', appearance: 'tint' };
const STATUS_SURRENDERED: SeatStatus = { text: '🏳️ Surrendered', color: 'subtle', appearance: 'tint' };
const STATUS_LOSER: SeatStatus = { text: '💔 Loser', color: 'danger', appearance: 'tint' };
const STATUS_EVEN: SeatStatus = { text: '🤝 Even', color: 'informative', appearance: 'tint' };
const STATUS_PUSH: SeatStatus = { text: '🤝 Push', color: 'informative', appearance: 'tint' };
const STATUS_PLAYING: SeatStatus = { text: 'Playing', color: 'brand', appearance: 'filled' };
const STATUS_YOUR_TURN: SeatStatus = { text: 'Your turn', color: 'brand', appearance: 'filled' };
const STATUS_STANDING: SeatStatus = { text: 'Standing', color: 'subtle', appearance: 'tint' };
const STATUS_DEALER_INIT: SeatStatus = { text: 'Dealer', color: 'subtle', appearance: 'tint' };
const STATUS_DEALER_WAITING: SeatStatus = { text: 'Dealer · Waiting', color: 'subtle', appearance: 'tint' };

const awayStatusCache = new Map<string, SeatStatus>();
const dealerTagCache = new Map<SeatStatus, SeatStatus>();

/**
 * The tag on a collapsed seat's chip: its status, or nothing. The dealer's tag also says what
 * the dealer is, since its chip has no heading: just "Dealer" before a game, then "Dealer ·
 * Waiting" while the players play, then "Dealer ·" and its status ("Playing", "Standing", its result).
 */
export function seatTag(player: IPlayer, gameStatus: GameStatus): SeatStatus | undefined {
  const status = seatStatus(player, gameStatus);
  if (!isDealer(player)) return status;
  if (!status) return gameStatus === GameStatus.Init ? STATUS_DEALER_INIT : STATUS_DEALER_WAITING;
  let cached = dealerTagCache.get(status);
  if (!cached) {
    cached = { ...status, text: `Dealer · ${status.text}` };
    dealerTagCache.set(status, cached);
  }
  return cached;
}

/** True when the player came out ahead in the settled round */
export function isSeatWinner(player: IPlayer, gameStatus: GameStatus): boolean {
  return isRoundOver(gameStatus) && (player.result === 'win' || player.result === 'blackjack');
}

/** True when the player came out behind in the settled round */
export function isSeatLoser(player: IPlayer, gameStatus: GameStatus): boolean {
  return isRoundOver(gameStatus) && player.result === 'loss';
}

/**
 * The most important status for a player, or undefined when there is nothing to say.
 * Checked in priority order: result, then busted, then whose turn it is, then standing.
 * A natural blackjack shows as soon as it is dealt, since that hand is already settled.
 */
export function seatStatus(player: IPlayer, gameStatus: GameStatus): SeatStatus | undefined {
  const roundOver = isRoundOver(gameStatus);
  const isActive = !!player.turn && !roundOver;

  if (player.result === 'blackjack' || (player.result === 'win' && player.isBlackjack)) return STATUS_BLACKJACK;
  if (player.isReadyToReturn) return STATUS_READY_TO_RETURN;
  if (player.awayTask) {
    let cached = awayStatusCache.get(player.awayTask);
    if (!cached) {
      cached = { text: `Away: ${getWorkTask(player.awayTask).shortLabel}`, color: 'subtle', appearance: 'tint' };
      awayStatusCache.set(player.awayTask, cached);
    }
    return cached;
  }
  if (player.isSittingOut) return STATUS_SITTING_OUT;
  if (player.isSurrendered) return STATUS_SURRENDERED;
  if (roundOver && player.result === 'win') return STATUS_WINNER;
  if (roundOver && player.result === 'loss') return player.isBusted ? STATUS_BUSTED : STATUS_LOSER;
  if (roundOver && player.result === 'push') return isDealer(player) ? STATUS_EVEN : STATUS_PUSH;
  if (player.isBusted) return STATUS_BUSTED;
  if (isActive) return player.isNPC ? STATUS_PLAYING : STATUS_YOUR_TURN;
  if (player.isStaying && !roundOver) return STATUS_STANDING;
  return undefined;
}

/** Human-readable outcome label shown below a settled hand */
export function formatHandResult(
  hand: Pick<PlayerHand, 'result' | 'isBusted' | 'isBlackjack' | 'isSurrendered'>,
): string | undefined {
  if (!hand.result) return undefined;
  if (hand.isSurrendered) return 'Surrendered';
  if (hand.isBusted) return 'Busted';
  if (hand.result === 'blackjack' || (hand.result === 'win' && hand.isBlackjack)) return 'Blackjack';
  switch (hand.result) {
    case 'win': return 'Won';
    case 'loss': return 'Lost';
    case 'push': return 'Push';
  }
}
