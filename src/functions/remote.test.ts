import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreName } from '../enums';
import { defaultProfileState } from './profiles';
import { claimNetlifyOwner, ensureOwnerId, fetchRemote, loadSyncState, markSynced, OWNER_API, pushRemote, saveSyncState, signOutNetlify, subscribeSyncState, SYNC_API } from './remote';

const OWNER = 'browser:3b2e6c1e-4f55-4a9e-9c1a-1d2e3f4a5b6c.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
const NETLIFY_OWNER = 'netlify:550e8400-e29b-41d4-a716-446655440000.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
const UNSIGNED = 'browser:3b2e6c1e-4f55-4a9e-9c1a-1d2e3f4a5b6c';
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('loadSyncState', () => {
  it('has no owner id until the server has issued one', () => {
    expect(loadSyncState()).toEqual({ syncedAt: { profiles: 0, game: 0, settings: 0 } });
    localStorage.setItem(StoreName.SYNCSTORE, '{not json');
    expect(loadSyncState().ownerId).toBeUndefined();
  });

  it('drops an id from before ids were signed, and its sync times with it', () => {
    localStorage.setItem(StoreName.SYNCSTORE, JSON.stringify({ ownerId: UNSIGNED, syncedAt: { profiles: 42, game: 7 } }));
    expect(loadSyncState()).toEqual({ syncedAt: { profiles: 0, game: 0, settings: 0 } });
    localStorage.setItem(StoreName.SYNCSTORE, JSON.stringify({ ownerId: UNSIGNED, syncedAt: 42 }));
    expect(loadSyncState()).toEqual({ syncedAt: { profiles: 0, game: 0, settings: 0 } });
  });

  it('round-trips the sync times and records one kind at a time', () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 42, game: 7, settings: 0 } });
    expect(loadSyncState()).toEqual({ ownerId: OWNER, syncedAt: { profiles: 42, game: 7, settings: 0 } });
    markSynced('game', 9);
    expect(loadSyncState().syncedAt).toEqual({ profiles: 42, game: 9, settings: 0 });
  });

});

describe('ensureOwnerId', () => {
  it('returns the stored id without asking the server', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 1, game: 2, settings: 0 } });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await ensureOwnerId()).toBe(OWNER);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks the server once, even for concurrent callers, and keeps what it issues', async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ ownerId: OWNER }, 201));
    vi.stubGlobal('fetch', fetch);
    const [a, b] = await Promise.all([ensureOwnerId(), ensureOwnerId()]);
    expect(a).toBe(OWNER);
    expect(b).toBe(OWNER);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]).toEqual([OWNER_API, expect.objectContaining({ method: 'POST' })]);
    expect(loadSyncState()).toEqual({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
  });

  it('resolves to undefined, and keeps nothing, when the server refuses or sends an unsigned id', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Server is not configured.' }, 500)));
    expect(await ensureOwnerId()).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ownerId: UNSIGNED }, 201)));
    expect(await ensureOwnerId()).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await ensureOwnerId()).toBeUndefined();
    expect(loadSyncState().ownerId).toBeUndefined();
  });
});

describe('fetchRemote', () => {
  it('returns the data and timestamp the server sends, under the kind', async () => {
    const profiles = defaultProfileState();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ profiles, updatedAt: 7 }));
    vi.stubGlobal('fetch', fetch);

    expect(await fetchRemote('profiles', OWNER)).toEqual({ data: profiles, updatedAt: 7 });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(SYNC_API.profiles);
    expect(init.headers.Authorization).toBe(`Bearer ${OWNER}`);
  });

  it('returns undefined on 404, bad bodies, and network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Not found.' }, 404)));
    expect(await fetchRemote('game', OWNER)).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ game: 'nope', updatedAt: 1 })));
    expect(await fetchRemote('game', OWNER)).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ profiles: {}, updatedAt: 1 })));
    expect(await fetchRemote('game', OWNER)).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await fetchRemote('profiles', OWNER)).toBeUndefined();
  });
});

describe('pushRemote', () => {
  it('PUTs the data under the kind and returns the server timestamp', async () => {
    const profiles = defaultProfileState();
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ updatedAt: 99 }));
    vi.stubGlobal('fetch', fetch);

    expect(await pushRemote('profiles', OWNER, profiles, true)).toBe(99);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(SYNC_API.profiles);
    expect(init).toMatchObject({ method: 'PUT', keepalive: true });
    expect(init.headers).toMatchObject({ Authorization: `Bearer ${OWNER}`, 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({ profiles });
  });

  it('returns undefined when the write is refused or fails, and conflict on 409', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Body too large.' }, 413)));
    expect(await pushRemote('game', OWNER, {})).toBeUndefined();
    const conflictFetch = vi.fn().mockResolvedValue(jsonResponse({ error: 'Conflict.', updatedAt: 100 }, 409));
    vi.stubGlobal('fetch', conflictFetch);
    expect(await pushRemote('game', OWNER, {}, false, 50)).toBe('conflict');
    expect(conflictFetch.mock.calls[0][1].headers['X-Expected-Updated-At']).toBe('50');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await pushRemote('game', OWNER, {})).toBeUndefined();
  });
});

describe('forgetting a rejected owner id', () => {
  it('drops the stored id and its sync times when the server answers 403, so a new one is issued', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Unknown owner id.' }, 403)));
    expect(await fetchRemote('profiles', OWNER)).toBeUndefined();
    expect(loadSyncState()).toEqual({ syncedAt: { profiles: 0, game: 0, settings: 0 } });

    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
    expect(await pushRemote('game', OWNER, {})).toBeUndefined();
    expect(loadSyncState().ownerId).toBeUndefined();
  });

  it('leaves a newer id alone when the rejection was for an older one', async () => {
    const replacement = `${OWNER.slice(0, -4)}ZZZZ`;
    saveSyncState({ ownerId: replacement, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Unknown owner id.' }, 403)));
    await fetchRemote('profiles', OWNER);
    expect(loadSyncState().ownerId).toBe(replacement);
  });

  it('keeps the id on other failures', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Database unavailable.' }, 503)));
    await fetchRemote('profiles', OWNER);
    expect(loadSyncState()).toEqual({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
  });
});

describe('claimNetlifyOwner and signOutNetlify', () => {
  it('exchanges a Netlify Identity session for a signed netlify owner id, flags anonymous merge, and notifies listeners', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 12, game: 8, settings: 0 } });
    const listener = vi.fn();
    const unsubscribe = subscribeSyncState(listener);
    const user = { name: 'Chris Odegard', email: 'chris@example.com', picture: 'https://example.com/avatar.png' };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ ownerId: NETLIFY_OWNER, user }, 200));
    vi.stubGlobal('fetch', fetch);

    const result = await claimNetlifyOwner();
    expect(result).toEqual({ ownerId: NETLIFY_OWNER, user });
    expect(fetch).toHaveBeenCalledWith(OWNER_API, expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ provider: 'netlify' }),
    }));
    expect(loadSyncState()).toEqual({
      ownerId: NETLIFY_OWNER,
      user,
      mergeAnonymous: true,
      mergedFromOwnerId: OWNER,
      syncedAt: { profiles: 0, game: 0, settings: 0 },
    });
    expect(listener).toHaveBeenCalledTimes(1);

    // Signing out clears the Netlify account, local stores, and notifies listeners
    localStorage.setItem(StoreName.GAMESTORE, '{"round":5}');
    localStorage.setItem(StoreName.PROFILESTORE, '{"selectedId":"chris"}');
    localStorage.setItem(StoreName.SETTINGSTORE, '{"themeMode":"light"}');
    signOutNetlify();
    expect(loadSyncState()).toEqual({ syncedAt: { profiles: 0, game: 0, settings: 0 } });
    expect(localStorage.getItem(StoreName.GAMESTORE)).toBeNull();
    expect(localStorage.getItem(StoreName.PROFILESTORE)).toBeNull();
    expect(localStorage.getItem(StoreName.SETTINGSTORE)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('returns an error message without altering sync state when Netlify sign-in fails', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Not signed in with Netlify Identity.' }, 401)));

    const result = await claimNetlifyOwner();
    expect(result).toEqual({ error: 'Not signed in with Netlify Identity.' });
    expect(loadSyncState()).toEqual({ ownerId: OWNER, syncedAt: { profiles: 4, game: 5, settings: 0 } });
  });

  it('deduplicates concurrent claimNetlifyOwner calls into a single /api/owner request', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    const user = { name: 'Chris Odegard', email: 'chris@example.com' };
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ ownerId: NETLIFY_OWNER, user }, 200));
    vi.stubGlobal('fetch', fetch);

    const [first, second] = await Promise.all([claimNetlifyOwner(), claimNetlifyOwner()]);
    expect(first).toEqual({ ownerId: NETLIFY_OWNER, user });
    expect(second).toEqual({ ownerId: NETLIFY_OWNER, user });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin' });
  });
});
