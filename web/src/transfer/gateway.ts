import { supabaseHeaders } from '../data/supabaseHeaders';

/** Where encrypted transfers are parked between two devices. It only ever sees opaque text. */
export interface TransferGateway {
  /** Stores [payload] under [id]; returns when it expires. */
  put(id: string, payload: string, ttlMinutes: number): Promise<Date>;

  /** The payload under [id], or null if there is none (never stored, expired, or already taken). */
  take(id: string, consume: boolean): Promise<string | null>;
}

export class TransferError extends Error {}

/** Talks to the put_transfer / take_transfer functions of supabase/migrations. Plain fetch: no SDK. */
export class SupabaseTransferGateway implements TransferGateway {
  constructor(
    private readonly url: string,
    private readonly anonKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async put(id: string, payload: string, ttlMinutes: number): Promise<Date> {
    const expiresAt = await this.rpc<string>('put_transfer', { p_id: id, p_payload: payload, p_ttl_minutes: ttlMinutes });
    return new Date(expiresAt);
  }

  async take(id: string, consume: boolean): Promise<string | null> {
    return this.rpc<string | null>('take_transfer', { p_id: id, p_consume: consume });
  }

  private async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const response = await this.fetchImpl(`${this.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...supabaseHeaders(this.anonKey) },
      body: JSON.stringify(args),
    });
    if (!response.ok) throw new TransferError(`${name} failed: ${response.status} ${await response.text()}`);
    return (await response.json()) as T;
  }
}
