// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FakeCommunity } from '../community/fake';
import { sqlDietPlans, SqlFoodLogRepository, SqlProfileRepository, SqlWorkoutRepository } from '../data/repositories';
import { Tables } from '../data/schema';
import { testStore } from '../data/testStore';
import { newDietPlan, newWorkout } from '../domain/edit';
import { withEntry, withWater, withoutEntry } from '../domain/foodLog';
import { newId } from '../domain/id';
import type { FoodItem } from '../domain/nutrition';
import { accountRpc } from '../data/supabaseRpc';
import { deriveKeys, seal } from '../transfer/crypto';
import { packBlock, shortIds, unpackBlock } from './blocks';
import { InMemorySyncServer } from './fake';
import { FULL, SupabaseSync } from './gateway';
import { Sync, newSyncCode, type SyncState } from './sync';

// jsdom lacks WebCrypto and Blob streams, which the encryption needs; Node has both.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
globalThis.Blob = NodeBlob as unknown as typeof Blob;

const food = (name: string): FoodItem => ({ id: `custom:${name}`, name, brand: null, per100g: { kcal: 100, protein: 1, carbs: 2, fat: 3 }, servingGrams: null });
const DAY = '2026-12-01';

const device = async (server: InMemorySyncServer, user = 'nick') => {
  const community = new FakeCommunity(server);
  community.nextUser = user;
  await community.signInWithGoogle();
  const store = testStore();
  const sync = new Sync(store, community.blocks, community.auth);
  let state: SyncState = { status: 'off' };
  sync.observe().subscribe((s) => { state = s; });
  const log = new SqlFoodLogRepository(store);
  return {
    community, store, sync, log,
    workouts: new SqlWorkoutRepository(store), diets: sqlDietPlans(store), profile: new SqlProfileRepository(store),
    phase: () => (state.status === 'on' ? state.phase : 'off'),
    eat: async (name: string) => log.saveDay(withEntry(await log.getDay(DAY), { id: newId(), meal: 'Lunch', portion: { food: food(name), grams: 100 } })),
    eaten: async () => (await log.getDay(DAY)).entries.map((e) => e.portion.food.name).sort(),
  };
};
type Device = Awaited<ReturnType<typeof device>>;

const turnOn = async (d: Device, code: string) => {
  const result = await d.sync.turnOn(code);
  await d.sync.syncNow();
  return result;
};

/** Two devices of one account that already hold the same data. */
const pair = async (prepare: (a: Device) => Promise<void> = async () => undefined) => {
  const server = new InMemorySyncServer();
  const [a, b] = [await device(server), await device(server)];
  const code = newSyncCode();
  await prepare(a);
  await turnOn(a, code);
  await turnOn(b, code);
  await a.sync.syncNow();
  return { server, a, b, code };
};

const workout = (title: string, date = DAY) => newWorkout(date, title);

describe('sync', () => {
  it('brings everything to a second device, and later changes and deletions both ways', async () => {
    const squat = { ...workout('Legs'), exercises: [{ id: newId(), name: 'Squat', notes: '', catalogId: null, restSeconds: null, restAfterSeconds: null, sets: [] }] };
    const push = workout('Push', '2026-11-03');
    const { a, b, server } = await pair(async (d) => {
      await d.workouts.save(squat);
      await d.workouts.save(push);
      await d.profile.setWeight(DAY, 80);
      await d.eat('Pasta');
    });
    expect(await b.workouts.getWorkout(squat.id)).toEqual(shortIds(squat));
    expect(await b.eaten()).toEqual(['Pasta']);

    await b.workouts.save({ ...squat, title: 'Heavy legs' });
    await b.workouts.delete(push.id);
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect((await a.workouts.getWorkout(squat.id))?.title).toBe('Heavy legs');
    expect(await a.workouts.getWorkout(push.id)).toBeUndefined();
    expect([a.phase(), b.phase()]).toEqual(['done', 'done']);

    // With nothing new, nothing travels.
    const sent = server.sent;
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(server.sent).toBe(sent);
  });

  it('the server sees neither the data nor what it is about', async () => {
    const { server } = await pair((d) => d.eat('Pasta'));
    const blocks = server.blocksOf('id-nick');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]!.id).toMatch(/^[0-9a-f]{64}$/);
    expect(atob(blocks[0]!.payload)).not.toMatch(/Pasta|food_log|2026/);
  });

  it('the last change to the same workout wins, on both devices', async () => {
    const w = workout('Legs');
    const { a, b } = await pair((d) => d.workouts.save(w));
    await a.workouts.save({ ...w, title: 'first' });
    await new Promise((done) => setTimeout(done, 5));
    await b.workouts.save({ ...w, title: 'last' });
    await b.sync.syncNow();
    await a.sync.syncNow();
    await b.sync.syncNow();
    for (const d of [a, b]) expect((await d.workouts.getWorkout(w.id))?.title).toBe('last');
  });

  it('joins what was eaten on two devices the same day, and still lets a food be removed', async () => {
    const { a, b } = await pair((d) => d.eat('Pasta'));
    await a.eat('Apple');
    await b.eat('Bread');
    await b.log.saveDay(withWater(await b.log.getDay(DAY), 500));
    await a.sync.syncNow();
    await b.sync.syncNow();
    await a.sync.syncNow();
    for (const d of [a, b]) {
      expect(await d.eaten()).toEqual(['Apple', 'Bread', 'Pasta']);
      expect((await d.log.getDay(DAY)).waterMl).toBe(500);
    }
    const day = await b.log.getDay(DAY);
    await b.log.saveDay(withoutEntry(day, day.entries.find((e) => e.portion.food.name === 'Pasta')!.id));
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect(await a.eaten()).toEqual(['Apple', 'Bread']);
  });

  it('keeps what a new device already had', async () => {
    const server = new InMemorySyncServer();
    const [a, b] = [await device(server), await device(server)];
    await a.eat('Apple');
    await b.eat('Bread');
    await b.workouts.save(workout('Mine'));
    const code = newSyncCode();
    await turnOn(a, code);
    await turnOn(b, code);
    await a.sync.syncNow();
    for (const d of [a, b]) {
      expect(await d.eaten()).toEqual(['Apple', 'Bread']);
      expect((await d.workouts.getWorkouts(DAY)).map((w) => w.title)).toEqual(['Mine']);
    }
  });

  it('ends with one active diet and one weigh-in a day when both devices chose', async () => {
    const { a, b } = await pair();
    await a.diets.save({ ...newDietPlan('Cut'), isActive: true });
    await a.profile.setWeight(DAY, 80);
    await new Promise((done) => setTimeout(done, 5));
    await b.diets.save({ ...newDietPlan('Bulk'), isActive: true });
    await b.profile.setWeight(DAY, 81);
    for (const d of [a, b, a, b]) await d.sync.syncNow();
    for (const d of [a, b]) {
      expect((await d.store.direct.list(Tables.dietPlans, 'is_active = 1')).map((p) => p.name)).toEqual(['Bulk']);
      expect((await d.store.direct.list(Tables.weightEntries)).map((w) => w.kg)).toEqual([81]);
    }
  });

  it('a change made on a device whose clock is behind still arrives', async () => {
    const w = workout('Legs');
    const { a, b } = await pair(async (d) => {
      await d.workouts.save(w);
      await d.store.direct.run('UPDATE workouts SET updated_at = ?', [Date.now() + 3_600_000]); // saved an hour "ahead"
    });
    await b.workouts.save({ ...w, title: 'edited' });
    await b.sync.syncNow();
    await a.sync.syncNow();
    expect((await a.workouts.getWorkout(w.id))?.title).toBe('edited');
  });

  it('refuses a wrong code, and never mixes two accounts', async () => {
    const { server, b } = await pair((d) => d.eat('Pasta'));
    const other = await device(server);
    expect(await other.sync.turnOn('nonsense')).toBe('invalidCode');
    expect(await other.sync.turnOn(newSyncCode())).toBe('wrongCode');
    expect(await other.eaten()).toEqual([]);

    b.community.nextUser = 'someone_else';
    await b.community.signInWithGoogle();
    await b.eat('Secret');
    await b.sync.syncNow();
    expect(b.phase()).toBe('signedOut');
    expect(server.blocksOf('id-someone_else')).toEqual([]);
  });

  it('says so when offline or out of room, and catches up afterwards', async () => {
    const { server, a, b } = await pair();
    server.offline = true;
    await a.eat('Apple');
    const quiet = console.error;
    console.error = () => undefined;
    await a.sync.syncNow();
    console.error = quiet;
    expect(a.phase()).toBe('offline');
    server.offline = false;
    server.capacity = 10;
    await a.sync.syncNow();
    expect(a.phase()).toBe('full');
    expect(await a.eaten()).toEqual(['Apple']);
    server.capacity = Infinity;
    await a.sync.syncNow();
    await b.sync.syncNow();
    expect(await b.eaten()).toEqual(['Apple']);
  });

  it('stops on the other devices when the data on the server is deleted or started again', async () => {
    const { a, b } = await pair((d) => d.eat('Pasta'));
    await a.sync.erase();
    expect(a.phase()).toBe('off');
    await b.eat('Apple');
    await b.sync.syncNow();
    expect(b.phase()).toBe('stopped');
    expect(await b.eaten()).toEqual(['Apple', 'Pasta']); // the device keeps its own

    await turnOn(a, newSyncCode());
    await b.sync.syncNow();
    expect(b.phase()).toBe('wrongCode');
  });
});

describe('the Supabase gateway', () => {
  it('calls the database functions as the signed-in user, and reads the line breaks Postgres puts in base64', async () => {
    const keys = await deriveKeys('CODE');
    const payload = await packBlock(keys, 'profile', [{ id: 'me', time: 1, value: { customKcal: 2000, notes: 'x'.repeat(200) } }]);
    const calls: unknown[] = [];
    const gateway = new SupabaseSync(accountRpc('https://x.supabase.co', 'sb_publishable_key', async () => 'user-jwt', (async (url: string, init: RequestInit) => {
      calls.push([url, JSON.parse(init.body as string)]);
      return new Response(JSON.stringify([{ id: 'a', version: 7, payload: payload.replace(/.{76}/g, '$&\n') }]));
    }) as unknown as typeof fetch));
    const [block] = await gateway.pull(3, [5]);
    expect(calls).toEqual([['https://x.supabase.co/rest/v1/rpc/pull_sync_blocks', { p_after: 3, p_skip: [5] }]]);
    expect(await unpackBlock(keys, block!.payload)).toMatchObject({ block: 'profile', docs: [{ time: 1, value: { customKcal: 2000 } }] });
  });

  it('does not call the server when signed out, and passes on why the server refused', async () => {
    let calls = 0;
    const answer = (async () => { calls++; return new Response('{"message":"sync storage is full"}', { status: 400 }); }) as unknown as typeof fetch;
    const gateway = (token: string | null) => new SupabaseSync(accountRpc('https://x.supabase.co', 'sb_publishable_key', async () => token, answer));
    await expect(gateway(null).pull(0, [])).rejects.toThrow('not signed in');
    expect(calls).toBe(0);
    await expect(gateway('user-jwt').put('a', 0, 'x')).rejects.toThrow(FULL);
  });

  it('a block from a newer version of the app is not touched', async () => {
    const keys = await deriveKeys('CODE');
    expect(await unpackBlock(keys, await seal('{"v":2}', keys.key))).toBe('outdated');
  });
});

describe('short ids', () => {
  it('cuts the ids inside, keeps the outer one, and changes nothing the second time', () => {
    const [id, inner] = [newId(), newId()];
    const short = shortIds({ id, planId: inner, sets: [{ id: inner }], food: { id: 'crea:1' } });
    expect(short).toEqual({ id, planId: inner, sets: [{ id: inner.slice(-8) }], food: { id: 'crea:1' } });
    expect(shortIds(short)).toEqual(short);
  });

  it('leaves the ids whole when two of them would become the same', () => {
    const value = { sets: [{ id: '00000000-0000-7000-8000-0000abcdef01' }, { id: '11111111-0000-7000-8000-0000abcdef01' }] };
    expect(shortIds(value)).toEqual(value);
  });
});
