import { z } from 'zod';
import { SYNCED_TABLES, Tables, type DocTable } from '../data/schema';
import type { FoodLogDay } from '../domain/foodLog';
import { open, seal, type TransferKeys } from '../transfer/crypto';

/**
 * What the server stores: blocks of many rows, each compressed and then encrypted on the device.
 * Rows of one month compress together to about a quarter of what they take one by one.
 */

/** A row as it travels: its value, or null when it was deleted, and when that happened (epoch ms). */
export interface SyncedDoc {
  readonly id: string;
  readonly time: number;
  readonly value: unknown;
}

/** Raise when a change to the format would confuse older versions of the app: they then stop syncing. */
const VERSION = 1;

const blockSchema = z.object({
  v: z.literal(VERSION),
  block: z.string(),
  docs: z.array(z.union([z.tuple([z.number(), z.null(), z.string()]), z.tuple([z.number(), z.record(z.string(), z.unknown())])])),
});

const byName = new Map<string, DocTable<never>>(Object.values(Tables).map((t) => [t.name, t as DocTable<never>]));

/** The table the rows of [block] belong to, or undefined if this version of the app has none. */
export const tableOf = (block: string): DocTable<unknown> | undefined => {
  const name = block.split('/')[0]!;
  return (SYNCED_TABLES as readonly string[]).includes(name) ? (byName.get(name) as DocTable<unknown>) : undefined;
};

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * [value] with the ids inside it cut to their last 8 characters. Random ids do not compress and were
 * most of a block; inside one workout or one day the short form is still unique. The value's own id
 * stays whole. Cutting twice changes nothing, so every device ends up with the same ids.
 */
export const shortIds = <T>(value: T): T => {
  const cut = new Map<string, string>();
  const short = JSON.parse(JSON.stringify(value), (key, v: unknown) => {
    if (key !== 'id' || typeof v !== 'string' || !UUID.test(v)) return v;
    cut.set(v, v.slice(-8));
    return v.slice(-8);
  }) as T;
  if (new Set(cut.values()).size < cut.size) return value; // two ids would become one
  return typeof value === 'object' && value !== null && 'id' in value ? { ...short, id: value.id } : short;
};

/** The name the server knows a block by: it says nothing about what is inside. */
export const blockId = async (keys: TransferKeys, block: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${keys.id}/${block}`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
};

export const packBlock = (keys: TransferKeys, block: string, docs: readonly SyncedDoc[]): Promise<string> =>
  seal(JSON.stringify({ v: VERSION, block, docs: docs.map((d) => (d.value === null ? [d.time, null, d.id] : [d.time, shortIds(d.value)])) }), keys.key);

/**
 * The rows of a block. 'unreadable' when it was not made with these keys; 'outdated' when a newer
 * version of the app wrote it. The values are not checked one by one: only a device with the
 * user's recovery code can have made them.
 */
export const unpackBlock = async (keys: TransferKeys, payload: string): Promise<{ block: string; docs: SyncedDoc[] } | 'unreadable' | 'outdated'> => {
  const text = await open(payload, keys.key);
  if (text === null) return 'unreadable';
  const parsed = blockSchema.safeParse(JSON.parse(text));
  const table = parsed.success ? tableOf(parsed.data.block) : undefined;
  if (!parsed.success || !table) return 'outdated';
  return {
    block: parsed.data.block,
    docs: parsed.data.docs.map(([time, value, id]) => ({ id: value === null ? id! : table.id(value), time, value })),
  };
};

/**
 * A day of food changed on two devices at once: everything logged on either. Where they disagree
 * on a food, [newer] wins; a food removed on one device while the other was logging comes back.
 */
export const mergeDays = (older: FoodLogDay, newer: FoodLogDay): FoodLogDay => {
  const [a, b] = [shortIds(older), shortIds(newer)];
  const known = new Set(b.entries.map((e) => e.id));
  const waterMl = Math.max(a.waterMl ?? 0, b.waterMl ?? 0);
  return { date: b.date, entries: [...b.entries, ...a.entries.filter((e) => !known.has(e.id))], ...(waterMl > 0 ? { waterMl } : {}) };
};
