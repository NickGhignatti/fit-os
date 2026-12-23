import { describe, expect, it } from 'vitest';
import type { ProgressEntry } from './progress';
import { isNewBest, lastTimeOf, nextSession, resultsOf, setsPerMuscle, trainingStats, volumeOf, volumePerWeek, weekStreak, withResults } from './trainingHistory';
import type { Exercise, ExercisePlan, ExerciseSet, Progression, Workout } from './workout';

let ids = 0;
const set = (reps: number, weight: number | null, over: Partial<ExerciseSet> = {}): ExerciseSet => ({
  id: `s${++ids}`, plannedReps: reps, plannedWeight: weight, actualReps: null, actualWeight: null, done: true, note: '', ...over,
});
const exercise = (name: string, sets: ExerciseSet[], catalogId: string | null = null): Exercise => ({
  id: `e${++ids}`, name, notes: '', sets, catalogId, restSeconds: null, restAfterSeconds: null,
});
const workout = (date: string, ...exercises: Exercise[]): Workout => ({
  id: `w${++ids}`, date, title: 'Session', exercises, planId: null, elapsedMs: 0, runningSince: null,
});

describe('results from workouts', () => {
  it('keeps the best done set of each session, by what was actually done', () => {
    const results = resultsOf([
      workout('2026-10-01', exercise('Squat', [set(5, 100), set(5, 100, { actualReps: 3, actualWeight: 120 }), set(5, 200, { done: false })])),
      workout('2026-10-08', exercise('squat', [set(5, 110)])),
    ]);
    expect(results.map((r) => [r.date, r.value, r.reps])).toEqual([['2026-10-01', 120, 3], ['2026-10-08', 110, 5]]);
    expect(new Set(results.map((r) => r.exerciseKey))).toEqual(new Set(['name:squat']));
  });

  it('measures holds by time and unloaded sets by reps, and skips sets of no reps', () => {
    const results = resultsOf([workout('2026-10-01',
      exercise('Plank', [set(1, null, { plannedSeconds: 45 }), set(1, null, { plannedSeconds: 60 })]),
      exercise('Pull-ups', [set(8, null), set(6, null)]),
      exercise('Dips', [set(8, null, { actualReps: 0 })]))]);
    expect(results.map((r) => [r.exerciseName, r.metric, r.value])).toEqual([['Plank', 'hold', 60], ['Pull-ups', 'reps', 8]]);
  });
});

describe('progress from both sources', () => {
  it('shows a result once when it was also logged by hand', () => {
    const results = resultsOf([workout('2026-10-01', exercise('Squat', [set(5, 100)])), workout('2026-10-08', exercise('Squat', [set(5, 105)]))]);
    const logged = { ...results[0]!, id: 'by-hand', note: 'belt on' };
    expect(withResults([logged], results).map((e) => [e.id, e.value])).toEqual([['by-hand', 100], [results[1]!.id, 105]]);
  });
});

describe('a new best', () => {
  const entry = (value: number): ProgressEntry => ({
    id: `p${++ids}`, exerciseKey: 'k', exerciseName: 'Squat', catalogId: null, metric: 'weight', value, reps: 5, date: '2026-10-01', note: '',
  });
  it('beats earlier sessions and every other set of this one', () => {
    expect(isNewBest(entry(105), [entry(100)], [])).toBe(true);
    expect(isNewBest(entry(105), [entry(100)], [entry(105)])).toBe(false);
    expect(isNewBest(entry(95), [entry(100)], [])).toBe(false);
  });
  it('is never announced in the first session of an exercise', () => {
    expect(isNewBest(entry(105), [], [entry(100)])).toBe(false);
  });
});

describe('last time', () => {
  const history = [
    workout('2026-10-01', exercise('Squat', [set(5, 100)], 'squat')),
    workout('2026-10-08', exercise('Squat', [set(5, 105, { actualReps: 4 }), set(5, 105), set(5, 105, { done: false })], 'squat')),
    workout('2026-10-10', exercise('Squat', [set(5, 110, { done: false })], 'squat')),
  ];
  it('is the latest earlier day with a done set, and lists only the done ones', () => {
    expect(lastTimeOf(history, { name: 'Squat', catalogId: 'squat' }, '2026-10-15')).toEqual({
      date: '2026-10-08', sets: [{ reps: 4, weight: 105, seconds: null }, { reps: 5, weight: 105, seconds: null }],
    });
    expect(lastTimeOf(history, { name: 'Squat', catalogId: 'squat' }, '2026-10-08')?.date).toBe('2026-10-01');
    expect(lastTimeOf(history, { name: 'Bench', catalogId: null }, '2026-10-15')).toBeNull();
  });
  it('fills in weights the plan leaves open, and only those', () => {
    const plan = { name: 'Squat', notes: '', catalogId: 'squat', restSeconds: null, restAfterSeconds: null };
    const [filled] = nextSession([{ ...plan, sets: [{ reps: 5, weight: null }, { reps: 5, weight: 60 }, { reps: 5, weight: null }] }], history, '2026-10-15');
    expect(filled!.sets.map((s) => s.weight)).toEqual([105, 60, 105]);
  });
});

describe('warm-ups and drops', () => {
  const session = workout('2026-10-01', exercise('Squat', [
    set(5, 200, { kind: 'warmup' }), set(5, 100), set(8, 60, { kind: 'drop' }),
  ], 'squat'));
  it('leaves warm-ups out of records, volume and sets, and counts a drop as part of its set', () => {
    expect(resultsOf([session]).map((r) => r.value)).toEqual([100]);
    expect(volumeOf(session)).toBe(980);
    expect([...setsPerMuscle([session], new Map([['squat', { primaryMuscles: ['quadriceps'], secondaryMuscles: [] }]] as const))]).toEqual([['quadriceps', 1]]);
    expect(lastTimeOf([session], { name: 'Squat', catalogId: 'squat' }, '2026-10-02')?.sets).toEqual([{ reps: 5, weight: 100, seconds: null }]);
  });
});

describe('progression', () => {
  /** The working sets of the next session, after one where [done] was lifted. */
  const next = (progression: Progression, done: [reps: number, weight: number | null][], reps = 5) => {
    const plan: ExercisePlan = { name: 'Squat', notes: '', catalogId: null, progression, sets: [{ reps: 3, weight: 40, kind: 'warmup' }, { reps, weight: 100 }, { reps, weight: 100 }] };
    const past = workout('2026-10-01', exercise('Squat', done.map(([r, w]) => set(r, w))));
    const [result] = nextSession([plan], [past], '2026-10-08');
    expect(result!.sets[0]).toEqual({ reps: 3, weight: 40, kind: 'warmup' });
    return result!.sets.slice(1).map((s) => [s.reps, s.weight]);
  };
  it('adds the step once every set reached its reps', () => {
    expect(next({ stepKg: 2.5, topReps: null }, [[5, 110], [6, 110]])).toEqual([[5, 112.5], [5, 112.5]]);
  });
  it('repeats the load after a missed rep or a missing set', () => {
    expect(next({ stepKg: 2.5, topReps: null }, [[5, 110], [4, 110]])).toEqual([[5, 110], [5, 110]]);
    expect(next({ stepKg: 2.5, topReps: null }, [[5, 110]])).toEqual([[5, 110], [5, 110]]);
  });
  it('climbs a rep range before the load, then starts the range over', () => {
    expect(next({ stepKg: 5, topReps: 12 }, [[10, 60], [8, 60]], 8)).toEqual([[11, 60], [9, 60]]);
    expect(next({ stepKg: 5, topReps: 12 }, [[12, 60], [12, 60]], 8)).toEqual([[8, 65], [8, 65]]);
  });
  it('starts loading a bodyweight exercise', () => {
    expect(next({ stepKg: 2.5, topReps: null }, [[5, null], [5, null]])).toEqual([[5, 2.5], [5, 2.5]]);
  });
});

describe('totals', () => {
  const workouts = [
    workout('2026-09-28', exercise('Squat', [set(5, 100), set(5, 100, { done: false })], 'squat')), // a Monday
    workout('2026-10-07', exercise('Squat', [set(10, 50)], 'squat')),
    workout('2026-10-08', exercise('Squat', [set(10, 50, { done: false })], 'squat')),
  ];
  it('adds up done sets only', () => {
    expect(volumeOf(workouts[0]!)).toBe(500);
    expect(trainingStats(workouts, '2026-10-09')).toEqual({ sessions: 2, thisMonth: 1, streak: 2 });
  });
  it('adds up the weight of each week, empty ones included', () => {
    expect(volumePerWeek(workouts, '2026-10-14', 4)).toEqual([
      { monday: '2026-09-21', kg: 0 }, { monday: '2026-09-28', kg: 500 }, { monday: '2026-10-05', kg: 500 }, { monday: '2026-10-12', kg: 0 },
    ]);
  });
  it('counts weeks in a row, and does not break the streak before this week is over', () => {
    expect(weekStreak(['2026-09-28', '2026-10-07'], '2026-10-12')).toBe(2);
    expect(weekStreak(['2026-09-28', '2026-10-07'], '2026-10-19')).toBe(0);
    expect(weekStreak([], '2026-10-12')).toBe(0);
  });
  it('counts a set in full for main muscles and by half for the others', () => {
    const muscles = new Map([['squat', { primaryMuscles: ['quadriceps'], secondaryMuscles: ['glutes'] }]] as const);
    expect([...setsPerMuscle([workouts[0]!, workout('2026-10-01', exercise('Unknown', [set(5, 10)]))], muscles)])
      .toEqual([['quadriceps', 1], ['glutes', 0.5]]);
  });
});
