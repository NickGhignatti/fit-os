import type { AuthGateway } from '../community/ports';
import { MONTHLY_TABLES, SYNCED_TABLES, SYNC_SETTINGS, Tables, blockOf } from '../data/schema';
import type { Docs, Store } from '../data/store';
import type { FoodLogDay } from '../domain/foodLog';
import type { Stream } from '../domain/repositories';
import { generateCode, normalizeCode } from '../transfer/code';
import { deriveKeys, type TransferKeys } from '../transfer/crypto';
import { blockId, mergeDays, packBlock, tableOf, unpackBlock, type SyncedDoc } from './blocks';
import { FULL, type SyncGateway } from './gateway';

/** 20 symbols = 100 bits: this code protects data that stays on the server, not for 30 minutes only. */
const CODE_LENGTH = 20;
export const newSyncCode = (): string => generateCode(CODE_LENGTH);

/** How long after a change it is sent, so a row of quick changes goes up once. */
const DELAY_MS = 5_000;
/** Rounds of "someone else wrote first, read again" before giving up until the next time. */
const MAX_ROUNDS = 5;

export type SyncPhase =
  | 'syncing'
  | 'done'
  /** The server did not answer; tried again at the next change or when the app comes back. */
  | 'offline'
  | 'full'
  /** Nobody is signed in, or someone else than who turned Sync on. */
  | 'signedOut'
  /** The server's data was made with another code: Sync was started again elsewhere. */
  | 'wrongCode'
  /** The server's data was deleted from another device. */
  | 'stopped'
  /** A newer version of the app wrote the data. */
  | 'outdated';

export type SyncState =
  | { readonly status: 'off' }
  | { readonly status: 'on'; readonly code: string; readonly phase: SyncPhase; readonly at: Date | null };

interface Settings {
  readonly code: string;
  /** The account Sync was turned on with: this device's data never goes to another one. */
  readonly owner: string;
  /** The last version read from the server. */
  readonly cursor: number;
}

/** What the server had of a block when last seen: its version, and when each row had changed. */
interface SeenBlock {
  readonly version: number;
  readonly times: Readonly<Record<string, number>>;
}

/** A row of this device: when it last changed, and whether that was its deletion. */
interface Mark {
  readonly id: string;
  readonly block: string;
  readonly time: number;
  readonly deleted: boolean;
}

class SyncProblem extends Error {
  constructor(readonly phase: SyncPhase) {
    super(phase);
  }
}

/** Sync was turned off, or on again with another code, while this run was going. */
class Superseded extends Error {}

/**
 * Keeps every device of an account equal, through encrypted blocks on the server. Each run reads
 * what others wrote, merges it row by row (the last change wins; days of food are joined), then
 * writes the blocks that differ. A write that finds a newer version starts over from reading.
 */
export class Sync {
  private state: SyncState = { status: 'off' };
  private readonly listeners = new Set<(state: SyncState) => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private derived: { code: string; keys: Promise<TransferKeys> } | null = null;
  private watching = false;

  constructor(
    private readonly store: Store,
    private readonly gateway: SyncGateway,
    private readonly auth: Pick<AuthGateway, 'observe'>,
  ) {}

  observe(): Stream<SyncState> {
    return {
      subscribe: (next, error) => {
        let stopped = false;
        this.listeners.add(next);
        this.settings(this.store.direct).then((settings) => {
          if (settings && this.state.status === 'off') this.state = { status: 'on', code: settings.code, phase: 'syncing', at: null };
          if (!stopped) next(this.state);
        }, error);
        return () => {
          stopped = true;
          this.listeners.delete(next);
        };
      },
    };
  }

  /** Syncs if it is on, and from then on after every change and each time the app comes back. */
  async start(): Promise<void> {
    if (!(await this.settings(this.store.direct))) return;
    this.watch();
    await this.syncNow();
  }

  /** Whether the signed-in account already has synced data, which needs its code. */
  async hasData(): Promise<boolean> {
    return (await this.gateway.pull(0, [])).length > 0;
  }

  /** Turns Sync on with a new code, or with the one of the data already there. Throws when offline. */
  async turnOn(input: string): Promise<'ok' | 'invalidCode' | 'wrongCode'> {
    const code = normalizeCode(input, CODE_LENGTH);
    if (code === null) return 'invalidCode';
    const owner = await this.owner();
    if (!owner) throw new Error('not signed in');
    const [first] = await this.gateway.pull(0, []);
    if (first && (await unpackBlock(await this.keysOf(code), first.payload)) === 'unreadable') return 'wrongCode';
    await this.store.background(async (docs) => {
      await this.forget(docs);
      await this.saveSettings(docs, { code, owner, cursor: 0 });
    });
    this.emit({ status: 'on', code, phase: 'syncing', at: null });
    this.watch();
    void this.syncNow();
    return 'ok';
  }

  /** Stops syncing here. This device keeps its data, and so does the server. */
  async turnOff(): Promise<void> {
    await this.store.background((docs) => this.forget(docs));
    this.emit({ status: 'off' });
  }

  /** Deletes the server's copy, for every device, and stops syncing here. */
  async erase(): Promise<void> {
    await this.gateway.clear();
    await this.turnOff();
  }

  /** Runs now; if a run is going, once more after it. */
  async syncNow(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.run();
      } while (this.again);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  // ---- one run ----------------------------------------------------------------

  private async run(): Promise<void> {
    const settings = await this.settings(this.store.direct);
    if (!settings) return;
    const show = (phase: SyncPhase, at = this.state.status === 'on' ? this.state.at : null) => this.emit({ status: 'on', code: settings.code, phase, at });
    show('syncing');
    try {
      if ((await this.owner()) !== settings.owner) throw new SyncProblem('signedOut');
      const keys = await this.keysOf(settings.code);
      let refused = false;
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const received = await this.pull(settings.code, keys);
        // Our version is gone and nothing took its place: the data was deleted.
        if (refused && !received) throw new SyncProblem('stopped');
        refused = !(await this.push(settings.code, keys));
        if (!refused) return show('done', new Date());
      }
      show('offline');
    } catch (cause) {
      if (cause instanceof Superseded) {
        if (!(await this.settings(this.store.direct))) this.emit({ status: 'off' });
        return;
      }
      if (cause instanceof SyncProblem) return show(cause.phase);
      if (cause instanceof Error && cause.message.includes(FULL)) return show('full');
      console.error('Sync failed', cause);
      show('offline');
    }
  }

  /** Reads and merges everything new; whether there was anything. */
  private async pull(code: string, keys: TransferKeys): Promise<boolean> {
    for (let received = false; ; received = true) {
      const { cursor } = await this.current(this.store.direct, code);
      const own = [...(await this.seen(this.store.direct)).values()].map((b) => b.version).filter((v) => v > cursor);
      const page = await this.gateway.pull(cursor, own);
      if (page.length === 0) return received;
      const blocks: { block: string; version: number; docs: SyncedDoc[] }[] = [];
      for (const stored of page) {
        const content = await unpackBlock(keys, stored.payload);
        if (content === 'unreadable') throw new SyncProblem('wrongCode');
        if (content === 'outdated') throw new SyncProblem('outdated');
        blocks.push({ ...content, version: stored.version });
      }
      await this.store.background(async (docs) => {
        const settings = await this.current(docs, code);
        const seen = await this.seen(docs);
        const marks = await this.marks(docs);
        for (const { block, version, docs: incoming } of blocks) {
          await this.merge(docs, block, incoming, marks, seen.get(block)?.times ?? {});
          await this.saveSeen(docs, block, { version, times: Object.fromEntries(incoming.map((d) => [d.id, d.time])) });
        }
        await this.keepOneActiveDiet(docs);
        await this.keepOneWeightPerDay(docs);
        await this.saveSettings(docs, { ...settings, cursor: page.at(-1)!.version });
      });
    }
  }

  /** Takes over what changed elsewhere. [before]: the times both sides agreed on last. */
  private async merge(docs: Docs, block: string, incoming: readonly SyncedDoc[], marks: ReadonlyMap<string, Mark>, before: SeenBlock['times']): Promise<void> {
    const table = tableOf(block)!;
    for (const { id, time, value } of incoming) {
      const mine = marks.get(`${table.name}/${id}`);
      if (mine?.time === time) continue;
      const changedHere = mine !== undefined && !mine.deleted && mine.time !== before[id];
      if (changedHere && value !== null && table.name === Tables.foodLogDays.name) {
        const here = (await docs.get(Tables.foodLogDays, id))!;
        const there = value as FoodLogDay;
        const day = mine.time > time ? mergeDays(there, here) : mergeDays(here, there);
        await docs.put(Tables.foodLogDays, day, Math.max(Date.now(), mine.time, time) + 1);
      } else if (mine === undefined || time > mine.time) {
        if (value !== null) await docs.put(table, value, time);
        else {
          await docs.noteDeleted(table, id, block, time);
          await docs.run(`DELETE FROM ${table.name} WHERE id = ?`, [id]);
        }
      }
    }
  }

  /** Writes every block that differs from what the server has; false when someone else wrote first. */
  private async push(code: string, keys: TransferKeys): Promise<boolean> {
    const seen = await this.seen(this.store.direct);
    const blocks = new Map<string, Mark[]>([...seen.keys()].map((block) => [block, []]));
    for (const mark of (await this.marks(this.store.direct)).values()) blocks.set(mark.block, [...(blocks.get(mark.block) ?? []), mark]);
    for (const [block, marks] of blocks) {
      const last = seen.get(block);
      if (last && marks.length === Object.keys(last.times).length && marks.every((m) => last.times[m.id] === m.time)) continue;
      const content = await this.content(block);
      const version = await this.gateway.put(await blockId(keys, block), last?.version ?? 0, await packBlock(keys, block, content));
      if (version === null) return false;
      await this.store.background(async (docs) => {
        await this.current(docs, code);
        await this.saveSeen(docs, block, { version, times: Object.fromEntries(content.map((d) => [d.id, d.time])) });
      });
    }
    return true;
  }

  // ---- what is on this device -------------------------------------------------

  /** Every row and every deletion, by "table/id". A row that exists wins over an old note of its deletion. */
  private async marks(docs: Docs): Promise<Map<string, Mark>> {
    const marks = new Map<string, Mark>();
    for (const d of await docs.all<{ id: string; block: string; doc_id: string; updated_at: number }>('SELECT id, block, doc_id, updated_at FROM deleted_docs')) {
      marks.set(d.id, { id: d.doc_id, block: d.block, time: d.updated_at, deleted: true });
    }
    for (const table of SYNCED_TABLES) {
      const date = MONTHLY_TABLES.includes(table) ? 'date' : 'NULL AS date';
      for (const r of await docs.all<{ id: string; date: string | null; updated_at: number }>(`SELECT id, ${date}, updated_at FROM ${table}`)) {
        marks.set(`${table}/${r.id}`, { id: r.id, block: blockOf(table, r.date), time: r.updated_at, deleted: false });
      }
    }
    return marks;
  }

  private async content(block: string): Promise<SyncedDoc[]> {
    const [name, month] = block.split('/');
    const rows = await this.store.direct.all<{ id: string; data: string; updated_at: number }>(
      `SELECT id, data, updated_at FROM ${name}${month ? ' WHERE substr(date, 1, 7) = ?' : ''} ORDER BY id`, month ? [month] : []);
    const gone = await this.store.direct.all<{ doc_id: string; updated_at: number }>('SELECT doc_id, updated_at FROM deleted_docs WHERE block = ? ORDER BY doc_id', [block]);
    const present = new Set(rows.map((r) => r.id));
    return [
      ...rows.map((r) => ({ id: r.id, time: r.updated_at, value: JSON.parse(r.data) as unknown })),
      ...gone.filter((d) => !present.has(d.doc_id)).map((d) => ({ id: d.doc_id, time: d.updated_at, value: null })),
    ];
  }

  /** Two devices may each have turned on a diet: the last one turned on stays. */
  private async keepOneActiveDiet(docs: Docs): Promise<void> {
    const active = await docs.list(Tables.dietPlans, 'is_active = 1', [], 'updated_at DESC, id');
    for (const diet of active.slice(1)) await docs.put(Tables.dietPlans, { ...diet, isActive: false });
  }

  /** Two devices may each have a weigh-in for a day: the last one saved stays. */
  private async keepOneWeightPerDay(docs: Docs): Promise<void> {
    const days = new Set<string>();
    for (const entry of await docs.list(Tables.weightEntries, '', [], 'updated_at DESC, id')) {
      if (days.has(entry.date)) await docs.delete(Tables.weightEntries, entry.id);
      days.add(entry.date);
    }
  }

  // ---- bookkeeping ------------------------------------------------------------

  private async settings(docs: Docs): Promise<Settings | null> {
    const [row] = await docs.all<{ data: string }>('SELECT data FROM meta WHERE id = ?', [SYNC_SETTINGS]);
    return row ? (JSON.parse(row.data) as Settings) : null;
  }

  private async current(docs: Docs, code: string): Promise<Settings> {
    const settings = await this.settings(docs);
    if (settings?.code !== code) throw new Superseded();
    return settings;
  }

  private saveSettings(docs: Docs, settings: Settings): Promise<void> {
    return docs.run('INSERT OR REPLACE INTO meta (id, data, updated_at) VALUES (?, ?, ?)', [SYNC_SETTINGS, JSON.stringify(settings), Date.now()]);
  }

  private async seen(docs: Docs): Promise<Map<string, SeenBlock>> {
    const rows = await docs.all<{ id: string; data: string }>('SELECT id, data FROM sync_blocks');
    return new Map(rows.map((r) => [r.id, JSON.parse(r.data) as SeenBlock]));
  }

  private saveSeen(docs: Docs, block: string, seen: SeenBlock): Promise<void> {
    return docs.run('INSERT OR REPLACE INTO sync_blocks (id, data, updated_at) VALUES (?, ?, ?)', [block, JSON.stringify(seen), Date.now()]);
  }

  private async forget(docs: Docs): Promise<void> {
    await docs.run('DELETE FROM meta WHERE id = ?', [SYNC_SETTINGS]);
    await docs.run('DELETE FROM sync_blocks');
    await docs.run('DELETE FROM deleted_docs');
  }

  /** Deriving the keys is slow on purpose, so they are kept while the code stays the same. */
  private keysOf(code: string): Promise<TransferKeys> {
    if (this.derived?.code !== code) this.derived = { code, keys: deriveKeys(code) };
    return this.derived.keys;
  }

  /** The id of who is signed in, once that is known. */
  private owner(): Promise<string | null> {
    return new Promise((resolve, reject) => {
      let stop: (() => void) | undefined;
      stop = this.auth.observe().subscribe((auth) => {
        if (auth.status === 'loading') return;
        resolve(auth.status === 'signedIn' ? auth.account.id : null);
        setTimeout(() => stop?.(), 0); // the first value may come before subscribe returns
      }, reject);
    });
  }

  private watch(): void {
    if (this.watching) return;
    this.watching = true;
    const now = () => { this.syncNow().catch((cause: unknown) => console.error('Sync failed', cause)); };
    const later = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(now, DELAY_MS);
    };
    this.store.db.onChange({ onChange: later }, { tables: [...SYNCED_TABLES], throttleMs: 1_000 });
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
  }

  private emit(state: SyncState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}
