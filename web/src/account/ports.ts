import type { Stream } from '../domain/repositories';
import type { SyncGateway } from '../sync/gateway';

export interface Account {
  readonly id: string;
  /** Shown only to its owner, to tell which Google account is in use. */
  readonly email: string;
}

export type AuthState =
  | { readonly status: 'loading' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly account: Account };

export interface AuthGateway {
  /** Emits the current state, then every change (signing in, out, being deleted). */
  observe(): Stream<AuthState>;
  /** Sends the user to Google; the app is reloaded on /profile when they come back signed in. */
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  /** Erases the account and its synced copy, then signs out. */
  deleteAccount(): Promise<'ok' | 'failed'>;
}

/** Everything that needs a Supabase project with accounts switched on. Null in builds without one. */
export interface Accounts {
  readonly auth: AuthGateway;
  /** The encrypted copy that Sync keeps for the account. */
  readonly blocks: SyncGateway;
}
