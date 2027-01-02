import React from 'react';
import { Avatar, Button, Field, Input, Text, makeStyles, tokens } from '@fluentui/react-components';
import {
  type AuthProvider,
  type Settings,
  getSettings,
  login,
  logout,
  oauthLogin,
  requestPasswordRecovery,
  signup,
  updateUser,
} from '@netlify/identity';
import { useCasino, useGameDispatch, useProfileDispatch, useSettingContext } from '../context';
import { GameAction } from '../enums';
import { botAccountsFor, defaultProfileState, seatsFor } from '../functions/profiles';
import { NetlifyUser, claimNetlifyOwner, loadSyncState, signOutNetlify, subscribeSyncState } from '../functions/remote';

type AuthMode = 'signin' | 'signup' | 'recovery';

const EXTERNAL_PROVIDERS: readonly { id: Exclude<AuthProvider, 'email'>; label: string }[] = [
  { id: 'github', label: 'GitHub' },
  { id: 'google', label: 'Google' },
  { id: 'gitlab', label: 'GitLab' },
  { id: 'bitbucket', label: 'Bitbucket' },
  { id: 'facebook', label: 'Facebook' },
];

const useStyles = makeStyles({
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    marginTop: tokens.spacingVerticalXS,
    padding: tokens.spacingVerticalS,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusLarge,
  },
  signedInRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: tokens.spacingHorizontalM,
  },
  identity: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    minWidth: 0,
  },
  identityText: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
  },
  subtle: {
    color: tokens.colorNeutralForeground3,
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
  },
  fieldsRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: tokens.spacingHorizontalS,
  },
  actions: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
  },
  error: {
    color: tokens.colorPaletteRedForeground1,
  },
  notice: {
    color: tokens.colorPaletteGreenForeground1,
  },
});

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() ? error.message.trim() : fallback;
}

export type NetlifyAccountSectionProps = {
  /** Override for tests; defaults to fetching Netlify Identity settings */
  identitySettings?: Settings | null;
  /** True when the user arrived via a password recovery email link */
  passwordRecovery?: boolean;
  /** Called once a new password has been saved or recovery is cancelled by signing out */
  onPasswordRecoveryDone?: () => void;
};

/**
 * Netlify Identity sign-in, sign-up, and account status section at the top of the
 * Players dialog. Hidden when Netlify Identity is not enabled and no user is signed in.
 */
export const NetlifyAccountSection: React.FC<NetlifyAccountSectionProps> = ({
  identitySettings: settingsOverride,
  passwordRecovery = false,
  onPasswordRecoveryDone,
}) => {
  const styles = useStyles();
  const profileDispatch = useProfileDispatch();
  const gameDispatch = useGameDispatch();
  const { toggleSetting } = useSettingContext();
  const { resetHoldem } = useCasino();

  const [user, setUser] = React.useState<NetlifyUser | undefined>(() => loadSyncState().user);
  const [loadedSettings, setLoadedSettings] = React.useState<Settings | null | undefined>(undefined);
  const settings = settingsOverride !== undefined ? settingsOverride : loadedSettings;
  const [mode, setMode] = React.useState<AuthMode>('signin');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [notice, setNotice] = React.useState<string>();

  React.useEffect(() => subscribeSyncState(() => setUser(loadSyncState().user)), []);

  React.useEffect(() => {
    if (settingsOverride !== undefined) return;
    if (import.meta.env.MODE === 'test' && import.meta.env.VITE_TEST_NETLIFY_IDENTITY !== 'true') return;
    let cancelled = false;
    void getSettings()
      .then((loaded) => {
        if (!cancelled) setLoadedSettings(loaded);
      })
      .catch(() => {
        if (!cancelled) setLoadedSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [settingsOverride]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(undefined);
    setNotice(undefined);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address.');
      return;
    }
    if (mode !== 'recovery' && !password) {
      setError('Enter your password.');
      return;
    }

    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      if (mode === 'recovery') {
        await requestPasswordRecovery(trimmedEmail);
        setNotice('If an account exists for that email, a password reset link has been sent.');
        return;
      }

      if (mode === 'signup') {
        const metadata = fullName.trim() ? { full_name: fullName.trim() } : undefined;
        const created = await signup(trimmedEmail, password, metadata);
        if (!created.confirmedAt && !settings?.autoconfirm) {
          setNotice('Check your email to confirm your account, then sign in.');
          setPassword('');
          setMode('signin');
          return;
        }
      } else {
        await login(trimmedEmail, password);
      }

      const result = await claimNetlifyOwner();
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setEmail('');
      setPassword('');
      setFullName('');
    } catch (err) {
      setError(errorMessage(err, mode === 'signup' ? 'Could not create account.' : 'Could not sign in with Netlify.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleOAuthLogin = (provider: Exclude<AuthProvider, 'email'>) => {
    setError(undefined);
    setNotice(undefined);
    try {
      oauthLogin(provider);
    } catch (err) {
      // @netlify/identity intentionally throws AuthError("Redirecting to OAuth provider") after setting window.location.href
      if (!(err instanceof Error && /redirecting/i.test(err.message))) {
        setError(errorMessage(err, 'Could not sign in with Netlify.'));
      }
    }
  };

  const handleUpdatePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newPassword) {
      setError('Enter a new password.');
      return;
    }

    setSubmitting(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await updateUser({ password: newPassword });
      setNewPassword('');
      setNotice('Password updated.');
      onPasswordRecoveryDone?.();
    } catch (err) {
      setError(errorMessage(err, 'Could not update password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = () => {
    void logout().catch(() => {});
    setError(undefined);
    setNotice(undefined);
    setNewPassword('');
    onPasswordRecoveryDone?.();
    const defaults = defaultProfileState();
    profileDispatch({ type: 'reset' });
    toggleSetting({ key: 'reset' });
    gameDispatch({ type: GameAction.ResetGame, clearActivityLog: true });
    gameDispatch({ type: GameAction.NewGame, players: seatsFor(defaults), botAccounts: botAccountsFor(defaults) });
    resetHoldem();
    signOutNetlify();
  };

  if (!user && !settings) return null;

  const emailEnabled = settings?.providers.email !== false;
  const externalProviders = settings
    ? EXTERNAL_PROVIDERS.filter((provider) => settings.providers[provider.id])
    : [];

  return (
    <section aria-labelledby="players-account-heading">
      <Text as="h3" id="players-account-heading" weight="semibold" block>Netlify Account</Text>
      {user ? (
        <div className={styles.card}>
          <div className={styles.signedInRow}>
            <div className={styles.identity}>
              <Avatar
                name={user.name}
                image={user.picture ? { src: user.picture } : undefined}
                size={36}
              />
              <div className={styles.identityText}>
                <Text weight="semibold">{user.name}</Text>
                {user.email && user.email !== user.name && (
                  <Text size={200} className={styles.subtle}>{user.email}</Text>
                )}
                <Text size={200} className={styles.subtle}>
                  Players, lifetime statistics, settings, and current game sync across browsers.
                </Text>
              </div>
            </div>
            <Button appearance="secondary" onClick={handleSignOut}>Sign out</Button>
          </div>
          {passwordRecovery && (
            <form className={styles.form} onSubmit={(e) => { void handleUpdatePassword(e); }} noValidate>
              <Field label="New password">
                <Input
                  type="password"
                  value={newPassword}
                  placeholder="Enter new password"
                  autoComplete="new-password"
                  disabled={submitting}
                  onChange={(_, data) => {
                    setNewPassword(data.value);
                    setError(undefined);
                  }}
                />
              </Field>
              <div className={styles.actions}>
                <Button type="submit" appearance="primary" disabled={submitting}>Update password</Button>
              </div>
            </form>
          )}
          {error && (
            <Text role="alert" size={200} className={styles.error} block>
              {error}
            </Text>
          )}
          {notice && (
            <Text role="status" size={200} className={styles.notice} block>
              {notice}
            </Text>
          )}
        </div>
      ) : (
        <div className={styles.card}>
          <Text size={200}>
            Sign in with Netlify to save your players, lifetime statistics, settings, and game in progress across browsers.
          </Text>
          {emailEnabled && (
            <form className={styles.form} onSubmit={(e) => { void handleSubmit(e); }} noValidate>
              <div className={styles.fieldsRow}>
                {mode === 'signup' && (
                  <Field label="Display name">
                    <Input
                      value={fullName}
                      placeholder="Optional"
                      autoComplete="name"
                      disabled={submitting}
                      onChange={(_, data) => setFullName(data.value)}
                    />
                  </Field>
                )}
                <Field label="Email">
                  <Input
                    type="email"
                    value={email}
                    placeholder="you@example.com"
                    autoComplete="email"
                    disabled={submitting}
                    onChange={(_, data) => {
                      setEmail(data.value);
                      setError(undefined);
                    }}
                  />
                </Field>
                {mode !== 'recovery' && (
                  <Field label="Password">
                    <Input
                      type="password"
                      value={password}
                      placeholder="Password"
                      autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      disabled={submitting}
                      onChange={(_, data) => {
                        setPassword(data.value);
                        setError(undefined);
                      }}
                    />
                  </Field>
                )}
              </div>
              <div className={styles.actions}>
                <Button type="submit" appearance="primary" disabled={submitting}>
                  {mode === 'signup' ? 'Create account' : mode === 'recovery' ? 'Send reset email' : 'Sign in'}
                </Button>
                {mode === 'signin' && !settings?.disableSignup && (
                  <Button appearance="subtle" disabled={submitting} onClick={() => switchMode('signup')}>
                    Create account
                  </Button>
                )}
                {mode === 'signin' && (
                  <Button appearance="subtle" disabled={submitting} onClick={() => switchMode('recovery')}>
                    Forgot password?
                  </Button>
                )}
                {mode !== 'signin' && (
                  <Button appearance="subtle" disabled={submitting} onClick={() => switchMode('signin')}>
                    Back to sign in
                  </Button>
                )}
              </div>
            </form>
          )}
          {externalProviders.length > 0 && (
            <div className={styles.actions}>
              {externalProviders.map((provider) => (
                <Button
                  key={provider.id}
                  appearance="secondary"
                  disabled={submitting}
                  onClick={() => handleOAuthLogin(provider.id)}
                >
                  {`Continue with ${provider.label}`}
                </Button>
              ))}
            </div>
          )}
          {error && (
            <Text role="alert" size={200} className={styles.error} block>
              {error}
            </Text>
          )}
          {notice && (
            <Text role="status" size={200} className={styles.notice} block>
              {notice}
            </Text>
          )}
        </div>
      )}
    </section>
  );
};
