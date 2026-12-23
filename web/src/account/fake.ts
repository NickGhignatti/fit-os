import type { Stream } from '../domain/repositories';
import { InMemorySyncServer } from '../sync/fake';
import type { SyncGateway } from '../sync/gateway';
import type { Account, Accounts, AuthGateway, AuthState } from './ports';

/** Accounts in memory, for tests. */
export class FakeAccounts implements Accounts, AuthGateway {
  readonly auth: AuthGateway = this;
  /** Synced data as the account signed in here sees it. Pass one server to two fakes to play two devices. */
  readonly blocks: SyncGateway;

  constructor(sync = new InMemorySyncServer()) {
    this.blocks = sync.forOwner(() => this.me()?.id ?? null);
  }

  private state: AuthState = { status: 'signedOut' };
  private readonly listeners = new Set<(s: AuthState) => void>();
  /** Who the next sign-in will be, so tests can pick. */
  nextUser = 'alice';
  signInRequests = 0;

  observe(): Stream<AuthState> {
    return {
      subscribe: (next) => {
        this.listeners.add(next);
        next(this.state);
        return () => void this.listeners.delete(next);
      },
    };
  }

  async signInWithGoogle(): Promise<void> {
    this.signInRequests++;
    this.emit({ status: 'signedIn', account: { id: `id-${this.nextUser}`, email: `${this.nextUser}@example.com` } });
  }

  async signOut(): Promise<void> {
    this.emit({ status: 'signedOut' });
  }

  async deleteAccount(): Promise<'ok' | 'failed'> {
    if (!this.me()) return 'failed';
    this.emit({ status: 'signedOut' });
    return 'ok';
  }

  private me(): Account | null {
    return this.state.status === 'signedIn' ? this.state.account : null;
  }

  private emit(state: AuthState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}
