import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Settings } from '@netlify/identity';
import App from '../App';
import { loadSyncState, saveSyncState } from '../functions/remote';
import { NetlifyAccountSection } from './NetlifyAccountSection';

const identityMocks = vi.hoisted(() => ({
  getSettings: vi.fn(),
  login: vi.fn(),
  signup: vi.fn(),
  logout: vi.fn(),
  oauthLogin: vi.fn(),
  requestPasswordRecovery: vi.fn(),
  updateUser: vi.fn(),
  getUser: vi.fn(),
  handleAuthCallback: vi.fn(),
  onAuthChange: vi.fn(() => () => {}),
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
const DEFAULT_SETTINGS: Settings = {
  autoconfirm: false,
  disableSignup: false,
  providers: {
    email: true,
    github: false,
    google: false,
    gitlab: false,
    bitbucket: false,
    facebook: false,
  },
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeAll(async () => {
  await import('./PlayersDialog');
});

beforeEach(() => {
  vi.stubEnv('VITE_TEST_NETLIFY_IDENTITY', 'true');
  identityMocks.getSettings.mockResolvedValue(DEFAULT_SETTINGS);
  identityMocks.logout.mockResolvedValue(undefined);
  identityMocks.updateUser.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000' });
  identityMocks.getUser.mockResolvedValue(null);
  identityMocks.handleAuthCallback.mockResolvedValue(null);
  identityMocks.onAuthChange.mockReturnValue(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openPlayersDialog() {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Players' }));
  await act(async () => { await vi.dynamicImportSettled(); });
  return screen.findByRole('dialog', { name: 'Players' }, { timeout: 5000 });
}

describe('NetlifyAccountSection in PlayersDialog', () => {
  it('stays hidden when Netlify Identity is not enabled and no user is signed in', async () => {
    identityMocks.getSettings.mockRejectedValue(new Error('Identity not configured'));
    const dialog = await openPlayersDialog();
    await act(async () => { await Promise.resolve(); });
    expect(within(dialog).queryByRole('heading', { name: 'Netlify Account' })).not.toBeInTheDocument();
  });

  it('signs in with email and password via Netlify Identity and /api/owner, and resets on sign-out', async () => {
    const user = {
      name: 'Chris Odegard',
      email: 'chris@example.com',
      picture: 'https://example.com/avatar.png',
    };
    identityMocks.login.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000', email: user.email, name: user.name });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ ownerId: NETLIFY_OWNER, user }, 200)));

    const dialog = await openPlayersDialog();

    // Create a local player before signing in
    fireEvent.change(within(dialog).getByPlaceholderText('Name'), { target: { value: 'Alex' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add player' }));
    expect(within(dialog).getByRole('radio', { name: 'Alex' })).toBeInTheDocument();

    // Sign in with Netlify Identity
    const emailInput = await within(dialog).findByLabelText('Email');
    fireEvent.change(emailInput, { target: { value: 'chris@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'secret123' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
      await Promise.resolve();
    });

    expect(identityMocks.login).toHaveBeenCalledWith('chris@example.com', 'secret123');
    expect(within(dialog).getByText('Chris Odegard')).toBeInTheDocument();
    expect(within(dialog).getByText('chris@example.com')).toBeInTheDocument();
    expect(loadSyncState().ownerId).toBe(NETLIFY_OWNER);

    // Signing out clears the Netlify account and resets local profiles back to defaults
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(identityMocks.logout).toHaveBeenCalledTimes(1);
    expect(loadSyncState().ownerId).toBeUndefined();
    expect(loadSyncState().user).toBeUndefined();
    expect(within(dialog).queryByRole('radio', { name: 'Alex' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: 'Chris' })).toBeChecked();
  });

  it('supports creating an account with email confirmation and requesting password recovery', async () => {
    identityMocks.signup.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000', email: 'new@example.com' });
    identityMocks.requestPasswordRecovery.mockResolvedValue(undefined);

    const dialog = await openPlayersDialog();

    // Switch to Create account
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Create account' }));
    fireEvent.change(within(dialog).getByLabelText('Display name'), { target: { value: 'New Player' } });
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'password123' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Create account' }));
      await Promise.resolve();
    });

    expect(identityMocks.signup).toHaveBeenCalledWith('new@example.com', 'password123', { full_name: 'New Player' });
    expect(within(dialog).getByRole('status')).toHaveTextContent(/check your email to confirm/i);

    // Switch to Forgot password
    fireEvent.click(within(dialog).getByRole('button', { name: 'Forgot password?' }));
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'new@example.com' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send reset email' }));
      await Promise.resolve();
    });

    expect(identityMocks.requestPasswordRecovery).toHaveBeenCalledWith('new@example.com');
    expect(within(dialog).getByRole('status')).toHaveTextContent(/password reset link has been sent/i);
  });

  it('renders enabled external OAuth providers and triggers oauthLogin without raising redirect errors', async () => {
    identityMocks.getSettings.mockResolvedValue({
      ...DEFAULT_SETTINGS,
      providers: { ...DEFAULT_SETTINGS.providers, github: true },
    });
    identityMocks.oauthLogin.mockImplementation(() => {
      throw new Error('Redirecting to OAuth provider');
    });

    const dialog = await openPlayersDialog();
    const githubButton = await within(dialog).findByRole('button', { name: 'Continue with GitHub' });
    fireEvent.click(githubButton);
    expect(identityMocks.oauthLogin).toHaveBeenCalledWith('github');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('completes password recovery when passwordRecovery is active', async () => {
    saveSyncState({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris Odegard', email: 'chris@example.com' },
      syncedAt: { profiles: 0, game: 0, settings: 0 },
    });
    const onPasswordRecoveryDone = vi.fn();

    render(
      <NetlifyAccountSection
        identitySettings={DEFAULT_SETTINGS}
        passwordRecovery
        onPasswordRecoveryDone={onPasswordRecoveryDone}
      />,
    );

    // Empty submit shows validation error
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a new password.');

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'new-secret-123' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update password' }));
      await Promise.resolve();
    });

    expect(identityMocks.updateUser).toHaveBeenCalledWith({ password: 'new-secret-123' });
    expect(screen.getByRole('status')).toHaveTextContent('Password updated.');
    expect(onPasswordRecoveryDone).toHaveBeenCalledTimes(1);
  });

  it('shows validation and server error alerts when sign-in fails', async () => {
    identityMocks.login.mockResolvedValue({ id: '550e8400-e29b-41d4-a716-446655440000' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ error: 'Not signed in with Netlify Identity.' }, 401)));

    const dialog = await openPlayersDialog();
    const signInButton = await within(dialog).findByRole('button', { name: 'Sign in' });

    // Missing email
    fireEvent.click(signInButton);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter your email address.');

    // Missing password
    fireEvent.change(within(dialog).getByLabelText('Email'), { target: { value: 'chris@example.com' } });
    fireEvent.click(signInButton);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter your password.');

    // Server rejects /api/owner
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'wrong' } });
    await act(async () => {
      fireEvent.click(signInButton);
      await Promise.resolve();
    });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Not signed in with Netlify Identity.');

    // Identity SDK rejects login
    identityMocks.login.mockRejectedValueOnce(new Error('Invalid email or password'));
    await act(async () => {
      fireEvent.click(signInButton);
      await Promise.resolve();
    });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('resets bot account work settings and app settings on sign-out even after a game has started', async () => {
    saveSyncState({
      ownerId: NETLIFY_OWNER,
      user: { name: 'Chris Odegard', email: 'chris@example.com' },
      syncedAt: { profiles: 0, game: 0, settings: 0 },
    });

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await act(async () => { await vi.dynamicImportSettled(); });
    fireEvent.click(await screen.findByRole('radio', { name: 'Light' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Close options' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(document.querySelector('[data-theme-mode]')).toHaveAttribute('data-theme-mode', 'light');

    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Players' }));
    await act(async () => { await vi.dynamicImportSettled(); });
    const dialog = await screen.findByRole('dialog', { name: 'Players' }, { timeout: 5000 });

    const ogionItem = within(dialog).getByRole('checkbox', { name: /Ogion/ }).closest('li')!;
    const allowReturnSwitch = within(ogionItem).getByRole('switch', { name: 'Let back when ready' });
    fireEvent.click(allowReturnSwitch);
    expect(allowReturnSwitch).toBeChecked();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(allowReturnSwitch).not.toBeChecked();
    expect(document.querySelector('[data-theme-mode]')).toHaveAttribute('data-theme-mode', 'dark');
  }, 15_000);

  it('does not leak the first signed-out user profiles into a second Netlify account on the same browser', async () => {
    const SECOND_NETLIFY_OWNER = 'netlify:660e8400-e29b-41d4-a716-446655440001.c2lnbmVkLWJ5LXRoZS1zZXJ2ZXItZm9yLXRlc3RzLTAx';
    identityMocks.login.mockResolvedValue({ id: '660e8400-e29b-41d4-a716-446655440001', email: 'b@example.com' });

    saveSyncState({
      ownerId: NETLIFY_OWNER,
      user: { name: 'User A', email: 'a@example.com' },
      syncedAt: { profiles: 10, game: 10, settings: 10 },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
      ownerId: SECOND_NETLIFY_OWNER,
      user: { name: 'User B', email: 'b@example.com' },
    }, 200)));

    const dialog = await openPlayersDialog();

    // User A creates a private profile
    fireEvent.change(within(dialog).getByPlaceholderText('Name'), { target: { value: 'SecretA' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add player' }));
    expect(within(dialog).getByRole('radio', { name: 'SecretA' })).toBeInTheDocument();

    // User A signs out
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(within(dialog).queryByRole('radio', { name: 'SecretA' })).not.toBeInTheDocument();

    // User B signs in on the same browser
    fireEvent.change(await within(dialog).findByLabelText('Email'), { target: { value: 'b@example.com' } });
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'password123' } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in' }));
      await Promise.resolve();
    });

    expect(within(dialog).getByText('User B')).toBeInTheDocument();
    expect(loadSyncState().ownerId).toBe(SECOND_NETLIFY_OWNER);
    expect(within(dialog).queryByRole('radio', { name: 'SecretA' })).not.toBeInTheDocument();
  });
});
