import { FULL, type StoredBlock, type SyncGateway } from './gateway';

/** The sync server in memory, with its rules, for tests: each account sees only its own blocks. */
export class InMemorySyncServer {
  private readonly accounts = new Map<string, Map<string, StoredBlock>>();
  private version = 0;
  /** Characters one account may store. */
  capacity = Infinity;
  offline = false;
  /** Blocks sent to devices so far. */
  sent = 0;

  blocksOf(owner: string): StoredBlock[] {
    return [...(this.accounts.get(owner)?.values() ?? [])];
  }

  forOwner(owner: () => string | null, pageSize = 3): SyncGateway {
    const mine = () => {
      if (this.offline) throw new TypeError('offline');
      const me = owner();
      if (!me) throw new Error('not signed in');
      if (!this.accounts.has(me)) this.accounts.set(me, new Map());
      return this.accounts.get(me)!;
    };
    return {
      pull: async (after, skip) => {
        const page = [...mine().values()].filter((b) => b.version > after && !skip.includes(b.version)).sort((a, b) => a.version - b.version).slice(0, pageSize);
        this.sent += page.length;
        return page;
      },
      put: async (id, base, payload) => {
        const blocks = mine();
        if ((blocks.get(id)?.version ?? 0) !== base) return null;
        const others = [...blocks.values()].filter((b) => b.id !== id).reduce((n, b) => n + b.payload.length, 0);
        if (others + payload.length > this.capacity) throw new Error(FULL);
        blocks.set(id, { id, version: ++this.version, payload });
        return this.version;
      },
      clear: async () => mine().clear(),
    };
  }
}
