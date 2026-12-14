export enum GameStatus {
  Init = 0,
  InProgress = 1,
  /** every seat's hand has a result; settlement follows */
  RoundOver = 3,
  GameOver = 4,
}
