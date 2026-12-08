import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { loadSyncState, saveSyncState } from '../functions/remote';

const GOOGLE_OWNER = 'google:107691503500061507151.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('OptionsPanel Clear Stores', () => {
  it('requires confirmation and drops the active owner id so cloud data is never overwritten', async () => {
    saveSyncState({
      ownerId: GOOGLE_OWNER,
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
    expect(loadSyncState().ownerId).toBe(GOOGLE_OWNER);
    expect(screen.queryByRole('region', { name: 'Confirm clear local data' })).not.toBeInTheDocument();

    // Re-open and confirm clears local data and drops the previous ownerId
    fireEvent.click(screen.getByRole('button', { name: 'Clear Stores' }));
    const confirmBox2 = screen.getByRole('region', { name: 'Confirm clear local data' });
    fireEvent.click(within(confirmBox2).getByRole('button', { name: 'Clear local data' }));

    expect(loadSyncState().ownerId).toBeUndefined();
    expect(loadSyncState().user).toBeUndefined();
    // No PUT was sent to the previous Google owner
    const putToOldOwner = fetchMock.mock.calls.some(([, init]) => {
      const headers = (init as RequestInit | undefined)?.headers as Record<string, string> | undefined;
      return (init as RequestInit | undefined)?.method === 'PUT'
        && headers?.Authorization === `Bearer ${GOOGLE_OWNER}`;
    });
    expect(putToOldOwner).toBe(false);
  }, 15_000);
});
