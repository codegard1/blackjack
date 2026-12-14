import type { Config } from '@netlify/functions';
import { json } from '../lib/handler';
import { readNetlifyIdentity } from '../lib/identity';
import { ConfigError } from '../lib/mongo';
import { mintOwnerId, NETLIFY_OWNER_KIND, readOwnerSecret } from '../lib/owner';
import { parseJsonBody } from '../lib/validate';

const MAX_OWNER_BODY_BYTES = 1024;

/**
 * POST /api/owner -> 201 { ownerId } (empty body: anonymous browser id)
 * POST /api/owner <- { provider: 'netlify' } -> 200 { ownerId, user } (Netlify Identity session)
 *
 * Issue a signed owner id to an anonymous browser or a verified Netlify Identity
 * account. The profiles, settings, and game functions refuse ids without a valid
 * signature. For a given Netlify Identity user id, the signed
 * `netlify:<id>.<signature>` id is deterministic, so every browser signed in to
 * that account shares the same cloud documents.
 */
export default async (req?: Request): Promise<Response> => {
  try {
    if (req && Number(req.headers.get('content-length') ?? 0) > MAX_OWNER_BODY_BYTES) {
      return json({ error: 'Body too large.' }, 413);
    }
    const text = req ? await req.text() : '';
    if (text.trim() === '') {
      return json({ ownerId: mintOwnerId() }, 201);
    }

    if (Buffer.byteLength(text) > MAX_OWNER_BODY_BYTES) {
      return json({ error: 'Body too large.' }, 413);
    }
    const parsed = parseJsonBody(text);
    if ('error' in parsed) {
      return json({ error: parsed.error }, 400);
    }
    if (parsed.body.provider !== NETLIFY_OWNER_KIND) {
      return json({ error: "Body must be { provider: 'netlify' }." }, 400);
    }

    const secret = readOwnerSecret();
    const identity = await readNetlifyIdentity();
    if (!identity) {
      return json({ error: 'Not signed in with Netlify Identity.' }, 401);
    }

    const { id, ...user } = identity;
    return json({ ownerId: mintOwnerId(NETLIFY_OWNER_KIND, secret, id), user }, 200);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`owner: ${error.message}`);
      return json({ error: 'Server is not configured.' }, 500);
    }
    console.error('owner: unexpected error', error);
    return json({ error: 'Authentication service unavailable.' }, 503);
  }
};

export const config: Config = {
  path: '/api/owner',
  method: 'POST',
  rateLimit: { action: 'rate_limit', aggregateBy: ['ip'], windowSize: 180, windowLimit: 10 },
};
