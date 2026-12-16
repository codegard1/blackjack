import historyFile from "../data/characterHistory.json";
import { CommunityStats, MAX_BALANCE_HISTORY, PlayerStats } from "../types";
import { withCommunity } from "./community";

export type CharacterHistory = {
  seed: number;
  rounds: number;
  sessions: number;
  /** each character's stats from the simulated rounds, keyed by character id */
  stats: Record<string, PlayerStats>;
  /** recent simulated bankroll snapshots for each computer character */
  balanceHistory?: Record<string, number[]>;
};

/**
 * The characters' simulated play history (see `npm run simulate-history`). It is kept
 * apart from the stats saved in the browser and added when a character's record is
 * shown, so regenerating it replaces the old history rather than adding to it.
 */
export const CHARACTER_HISTORY: CharacterHistory = historyFile;

/** Rounds a character played before joining this table, if any */
export function historyRounds(id: string): number {
  return CHARACTER_HISTORY.stats[id]?.numberOfGamesPlayed ?? 0;
}

/**
 * A character's record: their simulated history plus what they have played here.
 * Anyone without a history (a human player) gets their own stats back unchanged.
 */
export function withHistory(id: string, stats: PlayerStats): PlayerStats {
  const history = CHARACTER_HISTORY.stats[id];
  if (!history) return stats;
  const combined: PlayerStats = { ...stats };
  for (const key of Object.keys(history)) {
    if (key === 'winLossRatio') continue;
    combined[key] = (stats[key] ?? 0) + (history[key] ?? 0);
  }
  const won = combined.numberOfGamesWon;
  const lost = combined.numberOfGamesLost;
  combined.winLossRatio = (won > 0 ? won : 1) / (lost > 0 ? lost : 1);
  return combined;
}

/**
 * A character's bankroll history: their simulated history followed by what they have
 * played at this table, capped at MAX_BALANCE_HISTORY points.
 */
export function withBalanceHistory(id: string, localHistory: number[]): number[] {
  const history = CHARACTER_HISTORY.balanceHistory?.[id];
  if (!history || history.length === 0) return localHistory;
  return [...history, ...localHistory].slice(-MAX_BALANCE_HISTORY);
}

/** A character's full record: simulated history, every table's play, and this table's newest hands */
export function characterRecord(id: string, stats: PlayerStats, community: CommunityStats): PlayerStats {
  return withHistory(id, withCommunity(id, stats, community));
}

/** Hands in a character's record that were not played at this table */
export function roundsElsewhere(id: string, stats: PlayerStats, community: CommunityStats): number {
  const total = withCommunity(id, stats, community).numberOfGamesPlayed + historyRounds(id);
  return Math.max(0, total - (stats.numberOfGamesPlayed ?? 0));
}
