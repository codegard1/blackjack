import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { loadSyncState, saveSyncState } from '../functions/remote';

vi.mock('@netlify/identity', () => ({
  AUTH_EVENTS: { LOGIN: 'login', LOGOUT: 'logout', TOKEN_REFRESH: 'token_refresh', USER_UPDATED: 'user_updated', RECOVERY: 'recovery' },
  logout: vi.fn().mockResolvedValue(undefined),
  getUser: vi.fn().mockResolvedValue(null),
  handleAuthCallback: vi.fn().mockResolvedValue(null),
  onAuthChange: vi.fn(() => () => {}),
}));

const NETLIFY_OWNER = 'netlify:550e8400-e29b-41d4-a716-446655440000.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('OptionsPanel Clear Stores', () => {
  it('requires confirmation and drops the active owner id so cloud data is never overwritten', async () => {
    saveSyncState({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris Odegard', email: 'chris@example.com' },
      syncedAt: { profiles: 100, game: 100, settings: 100 },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await act(async () => { await vi.dynamicImportSettled(); });

    // Clicking Clear Stores shows inline confirmation without clearing yet
    fireEvent.click(screen.getByRole('button', { name: 'Clear Stores' }));
    const confirmBox = screen.getByRole('region', { name: 'Confirm clear local data' });
    expect(within(confirmBox).getByText(/cloud-synced data is not deleted/i)).toBeInTheDocument();

    // Cancel leaves local state and ownerId intact
    fireEvent.click(within(confirmBox).getByRole('button', { name: 'Cancel' }));
    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);
    expect(screen.queryByRole('region', { name: 'Confirm clear local data' })).not.toBeInTheDocument();

    // Re-open and confirm clears local data and drops the previous ownerId
    fireEvent.click(screen.getByRole('button', { name: 'Clear Stores' }));
    const confirmBox2 = screen.getByRole('region', { name: 'Confirm clear local data' });
    fireEvent.click(within(confirmBox2).getByRole('button', { name: 'Clear local data' }));

    expect(loadSyncState().ownerId).toBeUndefined();
    expect(loadSyncState().user).toBeUndefined();
    // No PUT was sent to the previous Netlify owner
    const putToOldOwner = fetchMock.mock.calls.some(([, init]) => {
      const headers = (init as RequestInit | undefined)?.headers as Record<string, string> | undefined;
      return (init as RequestInit | undefined)?.method === 'PUT'
        && headers?.Authorization === `Bearer ${NETLIFY_OWNER}`;
    });
    expect(putToOldOwner).toBe(false);
  }, 15_000);
});
