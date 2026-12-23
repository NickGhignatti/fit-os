import type { Rpc } from '../data/supabaseRpc';

/** A block as the server holds it: a name that says nothing, a version, and ciphertext. */
export interface StoredBlock {
  readonly id: string;
  /** Grows with every write to the account, so "after version N" is everything new since. */
  readonly version: number;
  readonly payload: string;
}

/**
 * The signed-in account's encrypted blocks. See supabase/migrations/20261224000000_sync.sql for the
 * server side.
 */
export interface SyncGateway {
  /** The next few blocks written after version [after], oldest first, without the versions in [skip]. Empty at the end. */
  pull(after: number, skip: readonly number[]): Promise<readonly StoredBlock[]>;
  /** Replaces version [base] of a block (0: a new one). The new version, or null if the server has another one. */
  put(id: string, base: number, payload: string): Promise<number | null>;
  /** Deletes every block of the account. */
  clear(): Promise<void>;
}

/** Part of the server's message when the account or the whole table has no room left. */
export const FULL = 'sync storage is full';

export class SupabaseSync implements SyncGateway {
  constructor(private readonly rpc: Rpc) {}

  pull(after: number, skip: readonly number[]): Promise<readonly StoredBlock[]> {
    return this.rpc('pull_sync_blocks', { p_after: after, p_skip: skip });
  }

  put(id: string, base: number, payload: string): Promise<number | null> {
    return this.rpc('put_sync_block', { p_id: id, p_base: base, p_payload: payload });
  }

  async clear(): Promise<void> {
    await this.rpc('clear_sync_blocks', {});
  }
}
