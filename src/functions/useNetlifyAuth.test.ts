import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthCallback } from '@netlify/identity';
import { loadSyncState, saveSyncState } from './remote';
import { useNetlifyAuth } from './useNetlifyAuth';

const identityMocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  handleAuthCallback: vi.fn(),
  onAuthChange: vi.fn(),
}));

vi.mock('@netlify/identity', () => ({
  AUTH_EVENTS: {
    LOGIN: 'login',
    LOGOUT: 'logout',
    TOKEN_REFRESH: 'token_refresh',
    USER_UPDATED: 'user_updated',
    RECOVERY: 'recovery',
  },
  ...identityMocks,
}));

const NETLIFY_OWNER = 'netlify:550e8400-e29b-41d4-a716-446655440000.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  localStorage.clear();
  identityMocks.getUser.mockResolvedValue(null);
  identityMocks.handleAuthCallback.mockResolvedValue(null);
  identityMocks.onAuthChange.mockReturnValue(() => {});
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('useNetlifyAuth', () => {
  it('claims a netlify owner id when handleAuthCallback resolves with a user', async () => {
    identityMocks.handleAuthCallback.mockResolvedValue({
      type: 'oauth',
      user: { id: '550e8400-e29b-41d4-a716-446655440000', email: 'chris@example.com' },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris', email: 'chris@example.com' },
    }, 200)));

    renderHook(() => useNetlifyAuth({ enabled: true }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);
    expect(identityMocks.getUser).not.toHaveBeenCalled();
  });

  it('hydrates an existing Netlify Identity session via getUser when no callback is present', async () => {
    identityMocks.getUser.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris', email: 'chris@example.com' },
    }, 200)));

    renderHook(() => useNetlifyAuth({ enabled: true }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);
  });

  it('reacts to cross-tab login and logout events via onAuthChange', async () => {
    let listener: AuthCallback | undefined;
    identityMocks.onAuthChange.mockImplementation((cb: AuthCallback) => {
      listener = cb;
      return () => {};
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris', email: 'chris@example.com' },
    }, 200)));
    const onRemoteSignOut = vi.fn();

    renderHook(() => useNetlifyAuth({ enabled: true, onRemoteSignOut }));
    await act(async () => { await Promise.resolve(); });

    // Cross-tab login claims owner id
    await act(async () => {
      listener?.('login', { id: '550e8400-e29b-41d4-a716-446655440000' });
      await Promise.resolve();
    });
    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);

    // Cross-tab logout invokes onRemoteSignOut
    saveSyncState({ ownerId: NETLIFY_OWNER, user: { name: 'Chris' }, syncedAt: { profiles: 0, game: 0, settings: 0 } });
    act(() => {
      listener?.('logout', null);
    });
    expect(onRemoteSignOut).toHaveBeenCalledTimes(1);
  });

  it('claims owner id and invokes onPasswordRecovery once on recovery callback', async () => {
    let listener: AuthCallback | undefined;
    identityMocks.onAuthChange.mockImplementation((cb: AuthCallback) => {
      listener = cb;
      return () => {};
    });
    identityMocks.handleAuthCallback.mockImplementation(() => {
      const recoveryUser = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'chris@example.com' };
      listener?.('recovery', recoveryUser);
      return Promise.resolve({ type: 'recovery', user: recoveryUser });
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris', email: 'chris@example.com' },
    }, 200)));
    const onPasswordRecovery = vi.fn();

    renderHook(() => useNetlifyAuth({ enabled: true, onPasswordRecovery }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);
    expect(onPasswordRecovery).toHaveBeenCalledTimes(1);
  });
});
