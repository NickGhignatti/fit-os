import { useEffect, useId, useState } from 'react';
import { useContainer, useStream } from '../app/hooks';
import type { AuthState } from '../account/ports';
import type { Stream } from '../domain/repositories';
import { useToast } from './hooks';
import { ConfirmDialog, Icons, Modal, Tiles } from './kit';
import { LegalLinks, MIN_AGE } from './Legal';
import { SyncDialog, syncLine, useSync } from './Sync';

const signedOut: Stream<AuthState> = {
  subscribe(next) {
    next({ status: 'signedOut' });
    return () => undefined;
  },
};

/** The sign-in state; undefined only before the app has asked. Builds without accounts are "signed out". */
export const useAuth = (): AuthState | undefined => useStream((c) => c.accounts?.auth.observe() ?? signedOut);

const GoogleMark = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
    <path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.3 0 11.8-2.1 15.7-5.7l-7.5-5.8c-2.1 1.4-4.8 2.3-8.2 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

const GoogleButton = ({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) => (
  <button className="btn google" disabled={disabled} onClick={onClick}><GoogleMark /> Sign in with Google</button>
);

/** Asks for explicit agreement before sending the user to Google. */
const SignInDialog = ({ onClose }: { onClose: () => void }) => {
  const { accounts } = useContainer();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const auth = useAuth();

  // Once signed in there is nothing left to ask.
  useEffect(() => {
    if (auth?.status === 'signedIn') onClose();
  }, [auth?.status, onClose]);

  const go = async () => {
    if (!accounts || !agreed) return;
    setBusy(true);
    setFailed(false);
    try {
      await accounts.auth.signInWithGoogle(); // leaves the page for Google
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <Modal title="Sign in" onClose={onClose}>
      <p className="muted">
        An account lets you keep your devices in sync. You do not need one to use the app. Your workouts, food and weight
        stay on your device unless you turn on Sync.
      </p>
      <p className="small muted">
        Google tells us who you are. We never show your name, email or photo to other people.
      </p>
      <label className="row" style={{ alignItems: 'flex-start', margin: '12px 0' }}>
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 4 }} />
        <span className="small">I am at least {MIN_AGE} years old and agree to the <LegalLinks />.</span>
      </label>
      {failed && <p className="danger-text" role="alert">Could not start sign-in. Check your connection and try again.</p>}
      <div className="actions">
        <button className="btn secondary" onClick={onClose}>Cancel</button>
        <GoogleButton disabled={!agreed || busy} onClick={() => void go()} />
      </div>
    </Modal>
  );
};

/**
 * The account card on the Settings screen: who you are on top, and what an account can do folded
 * away below it, folded again each time the screen opens. Hidden in builds without accounts.
 */
export const AccountSection = () => {
  const { accounts, sync } = useContainer();
  const toast = useToast();
  const auth = useAuth();
  const syncState = useSync();
  const [dialog, setDialog] = useState<'signIn' | 'sync' | 'delete' | null>(null);
  const [open, setOpen] = useState(false);
  const panel = useId();
  if (!accounts || !auth) return null;

  return (
    <>
      <h2>Account</h2>
      <section className="card" aria-label="Account">
        {auth.status === 'loading' && <p className="muted" role="status">Checking sign-in…</p>}
        {auth.status === 'signedOut' && (
          <div className="stack">
            <div className="profile-hero">
              <span className="avatar small" aria-hidden="true">{Icons.person}</span>
              <span className="grow">
                <span className="hero-title">Not signed in</span>
                <span className="hero-line muted">Sign in to sync your devices. Not needed to use the app.</span>
              </span>
            </div>
            <GoogleButton onClick={() => setDialog('signIn')} />
          </div>
        )}
        {auth.status === 'signedIn' && (
          <div className="stack">
            <button className="account-hero" aria-expanded={open} aria-controls={panel} aria-label="Account options" onClick={() => setOpen(!open)}>
              <span className="avatar small" aria-hidden="true">{auth.account.email.charAt(0).toUpperCase()}</span>
              <span className="grow">
                <span className="hero-title">{auth.account.email}</span>
                <span className="hero-line muted">Signed in with Google</span>
              </span>
              <span className="chevron" aria-hidden="true">{Icons.chevron}</span>
            </button>
            {open && (
              <div id={panel} className="stack">
                <Tiles actions={[
                  { label: 'Sync', line: syncLine(syncState), icon: Icons.sync, onSelect: () => setDialog('sync') },
                  { label: 'Sign out', line: 'Your data stays on this device', icon: Icons.signOut, onSelect: () => void accounts.auth.signOut() },
                ]} />
                <button className="link danger-text account-delete" onClick={() => setDialog('delete')}>Delete account</button>
              </div>
            )}
          </div>
        )}
      </section>

      {dialog === 'signIn' && <SignInDialog onClose={() => setDialog(null)} />}
      {dialog === 'sync' && <SyncDialog onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete your account?"
          message="This permanently removes your account and the synced copy of your data. Your workouts, food and weight on this device are not touched. This cannot be undone."
          confirmLabel="Delete account"
          onClose={() => setDialog(null)}
          onConfirm={() => void accounts.auth.deleteAccount().then(async (r) => {
            if (r === 'ok') await sync?.turnOff();
            toast(r === 'ok' ? 'Account deleted' : 'Could not delete the account. Try again.');
          })}
        />
      )}
    </>
  );
};
