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
