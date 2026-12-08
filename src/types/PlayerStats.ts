
export type PlayerStats = {
  [index: string]: number | undefined;
  numberOfGamesLost: number;
  numberOfGamesPlayed: number;
  numberOfGamesWon: number;
  numberOfTimesBlackjack: number;
  numberOfTimesBusted: number;
  /** hands ended by late surrender */
  numberOfTimesSurrendered?: number;
  /** total won on winning hands; no longer shown, kept so saved stats stay whole */
  totalWinnings: number;
  /** bank change across every settled hand, stakes included; negative when down */
  netResult: number;
  winLossRatio: number;
}

export const ADDITIVE_PLAYER_STAT_KEYS = [
  'numberOfGamesPlayed',
  'numberOfGamesWon',
  'numberOfGamesLost',
  'numberOfTimesBlackjack',
  'numberOfTimesBusted',
  'numberOfTimesSurrendered',
  'totalWinnings',
  'netResult',
] as const;

export type PlayerStatsKey = keyof PlayerStats;
