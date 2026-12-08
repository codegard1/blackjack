import { StoreName } from "../enums";

/**
 * Delete application entries from localStorage. Pass `{ includeSync: true }` to also
 * drop the browser/account sync state (`SYNCSTORE`).
 */
export function clearStores(options?: { includeSync?: boolean }) {
  localStorage.removeItem(StoreName.GAMESTORE);
  localStorage.removeItem(StoreName.DECKSTORE);
  localStorage.removeItem(StoreName.PLAYERSTORE);
  localStorage.removeItem(StoreName.SETTINGSTORE);
  localStorage.removeItem(StoreName.STATSTORE);
  localStorage.removeItem(StoreName.PROFILESTORE);
  if (options?.includeSync) {
    localStorage.removeItem(StoreName.SYNCSTORE);
  }
}
