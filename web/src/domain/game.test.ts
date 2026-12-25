import { describe, expect, it } from 'vitest';
import type { FoodLogDay } from './foodLog';
import { gameOn, isMet, levelOf, newMedals, ranksOf, recapOf } from './game';
import { medalsOf, recordsBroken, type History } from './medals';
import { addDays } from './plan';
import type { Metric, ProgressEntry } from './progress';
import type { MuscleLookup } from './trainingHistory';
import type { Workout } from './workout';

const MONDAY = '2026-10-12';
const EMPTY: History = { progress: [], workouts: [], food: [] };
const LIBRARY: MuscleLookup = new Map([
  ['Barbell_Deadlift', { primaryMuscles: ['lower_back'], secondaryMuscles: [] }],
  ['Barbell_Squat', { primaryMuscles: ['quadriceps'], secondaryMuscles: [] }],
]);

let ids = 0;
const workout = (date: string, name: string, catalogId: string | null, sets: readonly (readonly [reps: number, kg: number])[]): Workout => ({
  id: `w${++ids}`, date, title: 'W', planId: null, elapsedMs: 600_000, runningSince: null,
  exercises: [{
    id: `e${ids}`, name, notes: '', catalogId, restSeconds: null, restAfterSeconds: null,
    sets: sets.map(([reps, kg], i) => ({
      id: `s${ids}-${i}`, plannedReps: reps, plannedWeight: kg, plannedSeconds: null, actualReps: reps, actualWeight: kg, actualSeconds: null, done: true, note: '',
    })),
  }],
});
const entry = (exerciseName: string, metric: Metric, value: number, date = MONDAY): ProgressEntry =>
  ({ id: `p${++ids}`, exerciseKey: exerciseName, exerciseName, catalogId: null, metric, value, reps: null, date, note: '' });
const ate = (date: string): FoodLogDay => ({
  date, entries: [{ id: date, meal: 'Lunch', portion: { grams: 100, food: { id: 'crea:1', name: 'Pasta', brand: null, per100g: { kcal: 350, protein: 12, carbs: 70, fat: 1 }, servingGrams: null } } }],
});
const tier = (h: Partial<History>, id: string) => medalsOf({ ...EMPTY, ...h }).find((m) => m.id === id)!.tier;

describe('medals', () => {
  it('go by the heaviest set, even when a lighter one with more reps is worth more', () => {
    const bench = workout(MONDAY, 'Panca', 'Barbell_Bench_Press_-_Medium_Grip', [[1, 100], [10, 90]]);
    expect(tier({ workouts: [bench] }, 'gymBro')).toBe('gold');
    expect(tier({ workouts: [workout(MONDAY, 'Dumbbell Bench Press', 'Dumbbell_Bench_Press', [[1, 100]])] }, 'gymBro')).toBeNull();
  });

  it('know exercises typed by hand, in both languages', () => {
    expect(tier({ progress: [entry('Salto in lungo', 'length', 350)] }, 'raptor')).toBe('diamond');
    expect(tier({ progress: [entry('Broad Jump', 'length', 199)] }, 'raptor')).toBeNull();
  });

  it('keep the longest run of weeks, also after a break', () => {
    const weeks = [0, 7, 14, 21, 70].map((d) => workout(addDays(MONDAY, d), 'Squat', null, [[5, 50]]));
    expect(tier({ workouts: weeks }, 'metronome')).toBe('bronze');
  });

  it('give the last one only with all the others', () => {
    expect(tier({}, 'myth')).toBeNull();
    expect(medalsOf(EMPTY).every((m) => m.tier === null && m.result === null)).toBe(true);
  });

  it('are new only when better than before', () => {
    const now = medalsOf({ ...EMPTY, progress: [entry('Panca', 'weight', 85)] });
    expect(newMedals(new Map(), now).map((m) => [m.id, m.tier])).toEqual([['gymBro', 'silver']]);
    expect(newMedals(ranksOf(now), now)).toEqual([]);
  });
});

describe('records', () => {
  it('count each time a best is beaten, not the first result', () => {
    const progress = [entry('Squat', 'weight', 100, '2026-10-01'), entry('Squat', 'weight', 90, '2026-10-02'), entry('Squat', 'weight', 110, '2026-10-03')];
    expect(recordsBroken({ ...EMPTY, progress }).map((r) => r.value)).toEqual([110]);
  });
});

describe('points and levels', () => {
  it('ask for more at each level', () => {
    expect(levelOf(0)).toEqual({ number: 1, title: 'benchwarmer', from: 0, next: 100 });
    expect(levelOf(399).number).toBe(2);
    expect(levelOf(400)).toMatchObject({ number: 3, title: 'rookie', from: 400, next: 900 });
  });

  it('give nothing more for training on the sixth and seventh day', () => {
    const days = (n: number) => gameOn({ ...EMPTY, workouts: Array.from({ length: n }, (_, i) => workout(addDays(MONDAY, i), 'Curl', null, [[5, 10]])) }, addDays(MONDAY, 6), LIBRARY).points;
    expect(days(5)).toBeGreaterThan(days(4));
    expect(days(7)).toBe(days(5));
  });
});

describe('the challenge of the week', () => {
  // 40 weeks of deadlifts three times a week, squats in one of them only, and food logged.
  const start = '2026-01-05';
  const weeks = Array.from({ length: 40 }, (_, i) => addDays(start, 7 * i));
  const history: History = {
    progress: [],
    workouts: weeks.flatMap((m, i) => [
      ...[0, 2, 4].map((d) => workout(addDays(m, d), 'Deadlift', 'Barbell_Deadlift', [[5, 100]])),
      ...(i % 6 === 0 ? [workout(addDays(m, 5), 'Squat', 'Barbell_Squat', [[5, 60]])] : []),
    ]),
    food: weeks.flatMap((m) => [ate(m), ate(addDays(m, 1))]),
  };
  const on = (date: string, h = history) => gameOn(h, date, LIBRARY).challenge;

  it('changes from week to week, and stays the same through the week', () => {
    const last = weeks.at(-1)!;
    const four = [-28, -21, -14, -7].map((d) => on(addDays(last, d)));
    expect(new Set(four.map((c) => c.kind))).toEqual(new Set(['days', 'muscle', 'food', 'record']));
    expect(four.find((c) => c.kind === 'muscle')).toMatchObject({ muscle: 'quadriceps', goal: 6 }); // the neglected one
    expect(on(addDays(last, 6)).kind).toBe(on(last).kind);
  });

  it('asks a newcomer only to train twice', () => {
    for (const d of [0, 7, 14, 21]) expect(on(addDays(MONDAY, d), EMPTY)).toEqual({ kind: 'days', goal: 2, done: 0 });
    const two = { ...EMPTY, workouts: [workout(MONDAY, 'Curl', null, [[5, 10]]), workout(addDays(MONDAY, 1), 'Curl', null, [[5, 10]])] };
    expect(isMet(on(MONDAY, two))).toBe(true);
  });
});

describe('the recap of a week', () => {
  it('tells only what happened in it', () => {
    const history: History = {
      progress: [],
      workouts: [
        workout(addDays(MONDAY, -7), 'Deadlift', 'Barbell_Deadlift', [[5, 90]]),
        workout(MONDAY, 'Deadlift', 'Barbell_Deadlift', [[5, 100], [5, 100]]),
        workout(addDays(MONDAY, 7), 'Deadlift', 'Barbell_Deadlift', [[5, 200]]),
      ],
      food: [ate(MONDAY), ate(addDays(MONDAY, 1)), ate(addDays(MONDAY, 8))],
    };
    const recap = recapOf(history, MONDAY, LIBRARY);
    expect(recap).toMatchObject({ isEmpty: false, trainedDays: 1, minutes: 10, kg: 1000, topMuscle: 'lower_back', food: { days: 2, kcal: 350, protein: 12 } });
    expect(recap.records.map((r) => r.value)).toEqual([100]);
    expect(recap.medals.map((m) => [m.id, m.tier])).toEqual([['crane', 'bronze']]);
    expect(recap.points).toBeGreaterThanOrEqual(50 + 30 + 20 + 50);
    expect(recapOf(history, addDays(MONDAY, 21), LIBRARY)).toMatchObject({ isEmpty: true, points: 0, medals: [] });
  });
});
