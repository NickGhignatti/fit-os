import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Tables } from '../data/schema';
import type { Store } from '../data/store';
import { testStore } from '../data/testStore';
import { parseBackup } from '../data/backup';
import { SqlProfileRepository } from '../data/repositories';
import { targetsForProfile } from './nutritionTargets';
import { defaultProfile, type Profile } from './profile';
import { profileSchema } from './schemas';

const targets = (own: Partial<Profile>, weightKg: number | null = 80) => targetsForProfile({ ...defaultProfile, ...own }, weightKg);

describe('daily targets', () => {
  it('are none until there are calories, or all three macros, to start from', () => {
    expect(targets({})).toBeNull();
    expect(targets({ customProtein: 150, customFat: 70 })).toBeNull();
  });

  it('split the calories by body weight, and the calories add up', () => {
    const { kcal, protein, carbs, fat } = targets({ customKcal: 2000 })!;
    expect(kcal).toBe(2000);
    expect(protein).toBeCloseTo(144); // 1.8 g per kg
    expect(fat).toBeCloseTo(55.56, 1); // 25% of calories
    expect(protein * 4 + carbs * 4 + fat * 9).toBeCloseTo(2000);
    expect(targets({ customKcal: 2200 }, null)!.protein).toBeCloseTo(137.5); // 25% of calories without a weight
  });

  it('take a macro as given and work out carbs from what is left, never below zero', () => {
    const t = targets({ customKcal: 2000, customProtein: 200 })!;
    expect(t.protein).toBe(200);
    expect(t.carbs).toBeCloseTo((2000 - 200 * 4 - 2000 * 0.25) / 4);
    expect(targets({ customKcal: 1200, customProtein: 250, customFat: 100 })!.carbs).toBe(0);
    expect(targets({ customKcal: 2000, customFat: 0 })!.fat).toBe(0);
  });

  it('add up three macros when no calories are given, and prefer the calories when they are', () => {
    const macros = { customProtein: 150, customCarbs: 250, customFat: 70 };
    expect(targets(macros, null)).toEqual({ kcal: 150 * 4 + 250 * 4 + 70 * 9, protein: 150, carbs: 250, fat: 70 });
    expect(targets({ ...macros, customKcal: 2500 })!.kcal).toBe(2500);
  });
});

describe('profiles written by older versions', () => {
  const legacy = { sex: 'male', birthDate: null, heightCm: 180, activity: 'moderate', pace: 'maintain', customKcal: 2100 };

  it('validate, without the personal details asked back then and with the new targets empty', () => {
    expect(profileSchema.parse(legacy)).toEqual({ customKcal: 2100, customProtein: null, customCarbs: null, customFat: null, mealNames: null });
  });

  it('are accepted inside an old backup file', () => {
    const file = JSON.stringify({
      app: 'tracker', v: 1, exportedAt: 'x',
      data: { trainingPlans: [], dietPlans: [], workouts: [], foodLogDays: [], customFoods: [], favorites: [], weights: [], profile: legacy },
    });
    const parsed = parseBackup(file);
    expect(parsed.ok && parsed.backup.data.profile?.customProtein).toBeNull();
  });

  it('read back from the device with the new targets empty', async () => {
    const db = testStore();
    await db.docs.put(Tables.profile, { key: 'me', ...legacy } as never); // the row exactly as an older version stored it
    const profile = await new Promise<Profile>((resolve) => {
      new SqlProfileRepository(db).observeProfile().subscribe(resolve);
    });
    expect(profile.customKcal).toBe(2100);
    expect(profile.customProtein).toBeNull();
    expect(profile.customFat).toBeNull();

    await new SqlProfileRepository(db).saveProfile({ ...profile, customKcal: 2300 });
    expect(await db.direct.get(Tables.profile, 'me')).toMatchObject({ ...legacy, customKcal: 2300 }); // nothing already stored is lost
  });

  it('reject absurd targets from a file', () => {
    expect(() => profileSchema.parse({ ...legacy, customProtein: 99_999 })).toThrow();
    expect(() => profileSchema.parse({ ...legacy, customCarbs: -5 })).toThrow();
  });
});
