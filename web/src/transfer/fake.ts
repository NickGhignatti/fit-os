import { DeviceLinkError, type DeviceLinkGateway } from './deviceLink';
import { TransferError, type TransferGateway } from './gateway';

/** A gateway that keeps everything in memory, with the server's semantics; for tests and offline development. */
export class InMemoryTransferGateway implements TransferGateway {
  private readonly rows = new Map<string, { payload: string; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async put(id: string, payload: string, ttlMinutes: number): Promise<Date> {
    this.purge();
    if (this.rows.has(id)) throw new TransferError('duplicate id');
    const clamped = Math.max(5, Math.min(ttlMinutes, 1440));
    const expiresAt = this.now() + clamped * 60_000;
    this.rows.set(id, { payload, expiresAt });
    return new Date(expiresAt);
  }

  async take(id: string, consume: boolean): Promise<string | null> {
    this.purge();
    const row = this.rows.get(id);
    if (!row) return null;
    if (consume) this.rows.delete(id);
    return row.payload;
  }

  get size(): number {
    this.purge();
    return this.rows.size;
  }

  private purge(): void {
    for (const [id, row] of this.rows) if (row.expiresAt <= this.now()) this.rows.delete(id);
  }
}

/**
 * The server in memory, with its rules: rows belong to the account that wrote them, a new link
 * replaces the account's earlier one, and links expire after 30 minutes. For tests and development.
 */
export class InMemoryDeviceLinks implements DeviceLinkGateway {
  constructor(
    private readonly owner: () => string | null,
    private readonly now: () => number = Date.now,
    private readonly rows = new Map<string, { owner: string; parts: number; payload: string; expiresAt: number }>(),
  ) {}

  /** The same server, as seen by another device: [owner] tells who is signed in there. */
  forOwner(owner: () => string | null): InMemoryDeviceLinks {
    return new InMemoryDeviceLinks(owner, this.now, this.rows);
  }

  async put(id: string, part: number, parts: number, payload: string): Promise<Date> {
    const me = this.signedIn();
    this.purge();
    let expiresAt = this.now() + 30 * 60_000;
    if (part === 0) {
      for (const [k, row] of this.rows) if (row.owner === me) this.rows.delete(k);
    } else {
      const first = this.rows.get(`${id}/0`);
      if (!first || first.owner !== me || first.parts !== parts) throw new DeviceLinkError('link not started');
      expiresAt = first.expiresAt;
    }
    this.rows.set(`${id}/${part}`, { owner: me, parts, payload, expiresAt });
    return new Date(expiresAt);
  }

  async take(id: string, part: number): Promise<{ parts: number; payload: string } | null> {
    const me = this.signedIn();
    this.purge();
    const row = this.rows.get(`${id}/${part}`);
    return row && row.owner === me ? { parts: row.parts, payload: row.payload } : null;
  }

  async finish(id: string): Promise<void> {
    const me = this.signedIn();
    for (const [k, row] of this.rows) if (k.startsWith(`${id}/`) && row.owner === me) this.rows.delete(k);
  }

  get size(): number {
    this.purge();
    return this.rows.size;
  }

  private signedIn(): string {
    const me = this.owner();
    if (!me) throw new DeviceLinkError('not signed in');
    return me;
  }

  private purge(): void {
    for (const [k, row] of this.rows) if (row.expiresAt <= this.now()) this.rows.delete(k);
  }
}
