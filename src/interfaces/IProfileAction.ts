import { BotAccountState, PlayerStats, ProfileState, WorkTaskId } from "../types";

/**
 * Actions for the profile store
 */
export type IProfileAction =
  /** add a human profile named `name` and select it */
  | { type: 'create'; name: string }
  /** choose the human profile that plays the next game */
  | { type: 'select'; id: string }
  /** seat or unseat a computer character for the next game */
  | { type: 'toggleOpponent'; id: string }
  /**
   * update each profile's stats (via per-hand deltas or absolute snapshots), optional character
   * accounts, and optional wallets: `banks` sets the bank of each human profile it names
   */
  | { type: 'syncStats'; stats?: Record<string, PlayerStats>; deltas?: Record<string, Partial<PlayerStats>>; botAccounts?: Record<string, BotAccountState>; banks?: Record<string, number> }
  /** override or clear a computer character's work task, or toggle whether they return when ready */
  | { type: 'configureWork'; id: string; taskOverride?: WorkTaskId | null; allowReturn?: boolean }
  /** replace the whole store with a copy from the server, repaired like a saved one */
  | { type: 'replace'; state: ProfileState }
  /** back to the default profiles */
  | { type: 'reset' };
