import React from 'react';
import { AUTH_EVENTS, getUser, handleAuthCallback, onAuthChange } from '@netlify/identity';
import { claimNetlifyOwner, loadSyncState } from './remote';

export type NetlifyAuthOptions = {
  /** Called when the user signs out in another tab or session expires */
  onRemoteSignOut?: () => void;
  /** Called when a password recovery callback completes and the user must choose a new password */
  onPasswordRecovery?: () => void;
  /** Off during tests unless explicitly enabled */
  enabled?: boolean;
};

/**
 * Keep Netlify Identity's browser session in step with cloud sync on app startup:
 * - Processes URL hash auth callbacks (OAuth redirect, email confirmation, recovery)
 * - Claims a signed `netlify:<id>` owner id if a Netlify Identity session is already active
 * - Listens for cross-tab login and logout events via `onAuthChange`
 */
export function useNetlifyAuth({
  onRemoteSignOut,
  onPasswordRecovery,
  enabled = import.meta.env.MODE !== 'test',
}: NetlifyAuthOptions = {}): void {
  const onSignOutRef = React.useRef(onRemoteSignOut);
  const onRecoveryRef = React.useRef(onPasswordRecovery);
  React.useLayoutEffect(() => {
    onSignOutRef.current = onRemoteSignOut;
    onRecoveryRef.current = onPasswordRecovery;
  });

  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let notifiedRecovery = false;

    const notifyRecovery = () => {
      if (cancelled || notifiedRecovery) return;
      notifiedRecovery = true;
      onRecoveryRef.current?.();
    };

    const ensureClaimed = async () => {
      if (cancelled) return;
      const current = loadSyncState();
      if (current.ownerId?.startsWith('netlify:')) return;
      await claimNetlifyOwner();
    };

    void (async () => {
      try {
        const callback = await handleAuthCallback();
        if (cancelled) return;
        if (callback?.user) {
          await ensureClaimed();
          if (callback.type === 'recovery') {
            notifyRecovery();
          }
          return;
        }
      } catch {
        // Identity may not be enabled in this environment, or callback token may be invalid
      }
      const user = await getUser();
      if (!cancelled && user) {
        await ensureClaimed();
      }
    })();

    const unsubscribe = onAuthChange((event, user) => {
      if (event === AUTH_EVENTS.LOGIN && user) {
        void ensureClaimed();
      } else if (event === AUTH_EVENTS.RECOVERY && user) {
        void ensureClaimed().then(() => {
          notifyRecovery();
        });
      } else if (event === AUTH_EVENTS.LOGOUT) {
        if (loadSyncState().ownerId?.startsWith('netlify:')) {
          onSignOutRef.current?.();
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [enabled]);
}
