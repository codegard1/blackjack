import { IPlayer } from './IPlayer';
import { AnnouncementTone, PlayerHand, PlayingCardKey, SeatStatus } from '../types';

export interface ISeatChipProps {
  player: IPlayer;
  /** status label, if any */
  status?: SeatStatus;
  /** hand total to show; omit to hide it */
  total?: number;
  /** root hand (including any splitHands) for this seat */
  hand?: PlayerHand;
  /** whether hand totals should be displayed when `hand` is provided */
  showTotal?: boolean;
  /** gently bob the chip, used before the game starts */
  floating?: boolean;
  /** the seat's cards, shown face up or as a back as the table settings require */
  cards?: PlayingCardKey[];
  /** position in a group; staggers the floating animation */
  index?: number;
  /** set while this seat's result is announced: the chip pulses and brightens, ringed in the result's color */
  focus?: AnnouncementTone;
  /** when given, the chip is a button that brings this seat into focus */
  onSelect?: (key: string) => void;
}
