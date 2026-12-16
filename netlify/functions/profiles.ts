import type { Config } from '@netlify/functions';
import { createStateHandler } from '../lib/handler';
import { getDb, NPC_LEDGER_COLLECTION, PROFILES_COLLECTION } from '../lib/mongo';
import { NETLIFY_OWNER_KIND, verifyOwnerId } from '../lib/owner';
import { isOwnerId, MAX_BODY_BYTES, parseProfilesBody } from '../lib/validate';

/**
 * When a Netlify Identity account merges anonymous local progress, drop the old
 * browser owner's profiles and NPC ledger line so those hands are not counted
 * twice in community stats.
 */
async function retireMergedAnonymousOwner(req: Request, ownerId: string): Promise<void> {
  if (!ownerId.startsWith(`${NETLIFY_OWNER_KIND}:`)) return;
  const mergedFrom = req.headers.get('x-merged-from-owner');
  if (!mergedFrom || !mergedFrom.startsWith('browser:') || !isOwnerId(mergedFrom) || !verifyOwnerId(mergedFrom)) return;
  const db = getDb();
  await Promise.all([
    db.collection<{ _id: string }>(PROFILES_COLLECTION).deleteOne({ _id: mergedFrom }),
    db.collection<{ _id: string }>(NPC_LEDGER_COLLECTION).deleteOne({ _id: mergedFrom }),
  ]);
}

/**
 * Read or replace the profiles for one owner.
 *
 * GET /api/profiles  -> 200 { profiles, updatedAt } or 404
 * PUT /api/profiles  <- { profiles }  -> 200 { updatedAt }
 *
 * The owner id travels in the Authorization header, never in the address.
 */
export default createStateHandler({
  name: 'profiles',
  collection: PROFILES_COLLECTION,
  field: 'profiles',
  maxBodyBytes: MAX_BODY_BYTES,
  parse: parseProfilesBody,
  onAfterWrite: retireMergedAnonymousOwner,
});

export const config: Config = {
  path: '/api/profiles',
  method: ['GET', 'PUT'],
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip'], windowSize: 60, windowLimit: 60 },
};
