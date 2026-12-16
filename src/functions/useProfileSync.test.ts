import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileState } from '../types';
import { defaultProfileState, emptyStats, profileReducer } from './profiles';
import { claimNetlifyOwner, loadSyncState, saveSyncState } from './remote';
import { SYNC_DEBOUNCE_MS, useProfileSync } from './useProfileSync';

/** an id of the shape the server issues; the client only checks the shape */
const OWNER = 'browser:3b2e6c1e-4f55-4a9e-9c1a-1d2e3f4a5b6c.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
const NETLIFY_OWNER = 'netlify:550e8400-e29b-41d4-a716-446655440000.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

/** Render the hook over a real reducer so dispatched actions change the profiles */
function renderSync(initial: ProfileState, fetch: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetch);
  return renderHook(() => {
    const [profiles, dispatch] = React.useReducer(profileReducer, initial);
    useProfileSync(profiles, dispatch, { enabled: true });
    return { profiles, dispatch: dispatch };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useProfileSync', () => {
  it('replaces the local profiles when the server copy is newer', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 10, game: 0, settings: 0 } });
    const remote = profileReducer(defaultProfileState(), { type: 'create', name: 'Remote' });
    const fetch = vi.fn().mockResolvedValue(jsonResponse({ profiles: remote, updatedAt: 20 }));

    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();

    expect(result.current.profiles.profiles.some((profile) => profile.name === 'Remote')).toBe(true);
    expect(loadSyncState().syncedAt.profiles).toBe(20);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ignores a server copy of the wrong shape and sends the local one', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ profiles: { selectedId: 'x' }, updatedAt: 20 }))
      .mockResolvedValueOnce(jsonResponse({ updatedAt: 21 }));

    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();

    expect(result.current.profiles).toEqual(defaultProfileState());
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT' });
  });

  it('asks the server for an owner id first when this browser has none, then syncs under it', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ownerId: OWNER }, 201))
      .mockResolvedValueOnce(jsonResponse({ error: 'Not found.' }, 404))
      .mockResolvedValueOnce(jsonResponse({ updatedAt: 5 }));

    renderSync(defaultProfileState(), fetch);
    await flush();
    await flush();

    expect(fetch.mock.calls[0]).toEqual(['/api/owner', expect.objectContaining({ method: 'POST' })]);
    expect(fetch.mock.calls[1][0]).toBe('/api/profiles');
    expect(fetch.mock.calls[1][1].headers.Authorization).toBe(`Bearer ${OWNER}`);
    expect(loadSyncState()).toEqual({ ownerId: OWNER, syncedAt: { profiles: 5, game: 0, settings: 0 } });
  });

  it('replaces an owner id the server rejects and sends the local profiles under the new one', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 9, game: 9, settings: 0 } });
    const replacement = `${OWNER.slice(0, -4)}ZZZZ`;
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'Unknown owner id.' }, 403))
      .mockResolvedValueOnce(jsonResponse({ ownerId: replacement }, 201))
      .mockResolvedValueOnce(jsonResponse({ updatedAt: 30 }));
    const local = profileReducer(defaultProfileState(), { type: 'create', name: 'Kept' });

    const { result } = renderSync(local, fetch);
    await flush();
    await flush();

    expect(result.current.profiles).toEqual(local);
    expect(fetch.mock.calls[1][0]).toBe('/api/owner');
    expect(fetch.mock.calls[2][0]).toBe('/api/profiles');
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe(`Bearer ${replacement}`);
    expect(fetch.mock.calls[2][1]).toMatchObject({ method: 'PUT' });
    expect(loadSyncState()).toEqual({ ownerId: replacement, syncedAt: { profiles: 30, game: 0, settings: 0 } });
  });

  it('sends nothing while the server will not issue an owner id', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(loadSyncState().ownerId).toBeUndefined();

    act(() => result.current.dispatch({ type: 'create', name: 'Alex' }));
    expect(result.current.profiles.profiles.some((profile) => profile.name === 'Alex')).toBe(true);
  });

  it('pushes the local profiles when the server has nothing newer', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'Not found.' }, 404))
      .mockResolvedValueOnce(jsonResponse({ updatedAt: 5 }));

    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][1]).toMatchObject({ method: 'PUT' });
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ profiles: result.current.profiles });
    expect(loadSyncState().syncedAt.profiles).toBe(5);
  });

  it('sends a later change once it settles, and not an unchanged state', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    const fetch = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'Not found.' }, 404))
      .mockResolvedValue(jsonResponse({ updatedAt: 6 }));
    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    vi.useFakeTimers();
    act(() => result.current.dispatch({ type: 'create', name: 'Alex' }));
    act(() => result.current.dispatch({ type: 'toggleOpponent', id: 'ogion' }));
    expect(fetch).toHaveBeenCalledTimes(2);

    await act(async () => { await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS); });
    expect(fetch).toHaveBeenCalledTimes(3);
    const sent = JSON.parse(fetch.mock.calls[2][1].body).profiles as ProfileState;
    expect(sent.profiles.some((profile) => profile.name === 'Alex')).toBe(true);
    expect(sent.opponentIds).toEqual(['ogion']);

    // a dispatch that leaves the state as it is sends nothing
    act(() => result.current.dispatch({ type: 'select', id: 'nobody' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS); });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps working offline and pushes pending changes when the page is hidden', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(2);

    vi.useFakeTimers();
    act(() => result.current.dispatch({ type: 'create', name: 'Alex' }));
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await flush();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][1]).toMatchObject({ method: 'PUT', keepalive: true });
    expect(result.current.profiles.profiles.some((profile) => profile.name === 'Alex')).toBe(true);
  });

  it('merges anonymous local stats into existing Netlify account profiles and pushes the combined result on sign-in', async () => {
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 5, game: 0, settings: 0 } });
    const local = profileReducer(defaultProfileState(), {
      type: 'syncStats',
      stats: { chris: { ...emptyStats(), numberOfGamesPlayed: 3, numberOfGamesWon: 2, netResult: 40 } },
    });
    const remote = profileReducer(defaultProfileState(), {
      type: 'syncStats',
      stats: { chris: { ...emptyStats(), numberOfGamesPlayed: 7, numberOfGamesWon: 4, netResult: 60 } },
    });
    const user = { name: 'Chris Odegard', email: 'chris@example.com' };

    const fetch = vi.fn()
      // 1. Initial anonymous GET /api/profiles
      .mockResolvedValueOnce(jsonResponse({ profiles: local, updatedAt: 10 }))
      // 2. POST /api/owner for Netlify sign-in
      .mockResolvedValueOnce(jsonResponse({ ownerId: NETLIFY_OWNER, user }, 200))
      // 3. GET /api/profiles for Netlify ownerId
      .mockResolvedValueOnce(jsonResponse({ profiles: remote, updatedAt: 50 }))
      // 4. PUT /api/profiles with merged profiles
      .mockResolvedValueOnce(jsonResponse({ updatedAt: 55 }));

    const { result } = renderSync(local, fetch);
    await flush();

    await act(async () => {
      await claimNetlifyOwner();
    });
    await flush();
    await flush();

    const chris = result.current.profiles.profiles.find((p) => p.id === 'chris');
    expect(chris?.stats.numberOfGamesPlayed).toBe(10);
    expect(chris?.stats.numberOfGamesWon).toBe(6);
    expect(chris?.stats.netResult).toBe(100);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch.mock.calls[3][0]).toBe('/api/profiles');
    expect(fetch.mock.calls[3][1]).toMatchObject({
      method: 'PUT',
      headers: expect.objectContaining({ Authorization: `Bearer ${NETLIFY_OWNER}` }),
    });
    expect(loadSyncState()).toEqual({
      ownerId: NETLIFY_OWNER,
      user,
      syncedAt: { profiles: 55, game: 0, settings: 0 },
    });
  });

  it('refetches and applies the newer remote copy when a PUT returns 409 Conflict', async () => {
    vi.useFakeTimers();
    saveSyncState({ ownerId: OWNER, syncedAt: { profiles: 10, game: 0, settings: 0 } });
    const newerRemote = profileReducer(defaultProfileState(), { type: 'create', name: 'OtherTab' });

    const fetch = vi.fn()
      // 1. Initial GET matches syncedAt
      .mockResolvedValueOnce(jsonResponse({ profiles: defaultProfileState(), updatedAt: 10 }))
      // 2. Debounced PUT gets 409 Conflict
      .mockResolvedValueOnce(jsonResponse({ error: 'Conflict.', updatedAt: 25 }, 409))
      // 3. Refetch GET returns newer remote copy
      .mockResolvedValueOnce(jsonResponse({ profiles: newerRemote, updatedAt: 25 }));

    const { result } = renderSync(defaultProfileState(), fetch);
    await flush();

    act(() => result.current.dispatch({ type: 'create', name: 'StaleLocal' }));
    await act(async () => {
      vi.advanceTimersByTime(SYNC_DEBOUNCE_MS);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.profiles.profiles.some((p) => p.name === 'OtherTab')).toBe(true);
    expect(loadSyncState().syncedAt.profiles).toBe(25);
    expect(fetch.mock.calls[1][1].headers['X-Expected-Updated-At']).toBe('10');
  });
});
