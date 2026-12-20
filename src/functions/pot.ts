import { GameState, PotShare } from "../types";
import { allPlayers } from "./playerStore";

/** True for the log entries where money went into the pot */
const isPotEvent = (event: string | undefined): boolean => event === 'ante' || event === 'bet' || event === 'double' || event === 'split';

/**
 * What each player has put into the pot in the current hand: the ante and every wager,
 * double down and split, added up per player in the order they first put money in.
 * Taken from the activity log, so a cleared log has nothing to show.
 * @param state current game state
 */
export function potBreakdown(state: GameState): PotShare[] {
  const { activityLog } = state;
  if (activityLog.length === 0) return [];
  const sessionId = activityLog[activityLog.length - 1].sessionId;
  let start = activityLog.length - 1;
  while (start > 0) {
    const prev = activityLog[start - 1];
    if (prev.sessionId !== sessionId || prev.round !== state.round) break;
    start -= 1;
  }

  const players = allPlayers(state.playerStore);
  const shares = new Map<string, PotShare>();
  for (let i = start; i < activityLog.length; i += 1) {
    const entry = activityLog[i];
    const amount = -(entry.amount ?? 0);
    if (entry.round !== state.round || entry.sessionId !== sessionId || !isPotEvent(entry.event) || amount <= 0) continue;
    const share = shares.get(entry.name);
    if (share) {
      share.amount += amount;
    } else {
      shares.set(entry.name, {
        name: entry.name,
        amount,
        playerKey: players.find((player) => player.title === entry.name)?.key,
      });
    }
  }
  return [...shares.values()];
}
