import { PlayerHandList, PlayingCardKey } from "../types";

export interface DeckState {
  cardKeys: PlayingCardKey[];
  playerHands: PlayerHandList;
}
