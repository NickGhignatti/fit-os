import { describe, expect, it } from 'vitest';
import { newWorkout } from './edit';
import { afterSet } from './sessionFlow';
import type { ExercisePlan, SetKind, Workout } from './workout';

const plan = (name: string, sets: (SetKind | null)[], over: Partial<ExercisePlan> = {}): ExercisePlan => ({
  name, notes: '', catalogId: null, restSeconds: 60, restAfterSeconds: 180, sets: sets.map((kind) => ({ reps: 5, weight: 50, kind })), ...over,
});

/** Ticks sets ("Row 1") in order and says what follows the last one. */
const after = (workout: Workout, ...ticks: string[]) => {
  let w = workout;
  let last = '';
  for (const tick of ticks) {
    const [name, number] = tick.split(' ');
    last = w.exercises.find((e) => e.name === name)!.sets[Number(number) - 1]!.id;
    w = { ...w, exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === last ? { ...s, done: true } : s)) })) };
  }
  const result = afterSet(w, last);
  return result && { ...result, ...('next' in result ? { next: result.next?.name ?? null } : {}) };
};

describe('after a set', () => {
  it('rests, then moves on to the next exercise', () => {
    const w = newWorkout('2026-10-01', 'Pull', [plan('Row', [null, null]), plan('Curl', [null])]);
    expect(after(w, 'Row 1')).toEqual({ kind: 'rest', seconds: 60 });
    expect(after(w, 'Row 1', 'Row 2')).toEqual({ kind: 'finished', next: 'Curl', seconds: 180 });
    expect(after(w, 'Row 1', 'Row 2', 'Curl 1')).toEqual({ kind: 'finished', next: null, seconds: 180 });
  });

  it('goes straight into a drop set', () => {
    const w = newWorkout('2026-10-01', 'Pull', [plan('Row', [null, 'drop', null])]);
    expect(after(w, 'Row 1')).toEqual({ kind: 'go_on', next: 'Row' });
    expect(after(w, 'Row 1', 'Row 2')).toEqual({ kind: 'rest', seconds: 60 });
  });

  it('alternates a superset, resting after each round', () => {
    const w = newWorkout('2026-10-01', 'Arms', [plan('Curl', ['warmup', null, null], { supersetWithNext: true }), plan('Dip', [null, null]), plan('Row', [null])]);
    expect(after(w, 'Curl 1')).toEqual({ kind: 'rest', seconds: 60 }); // a warm-up is no round
    expect(after(w, 'Curl 1', 'Curl 2')).toEqual({ kind: 'go_on', next: 'Dip' });
    expect(after(w, 'Curl 1', 'Curl 2', 'Dip 1')).toEqual({ kind: 'rest', seconds: 60 });
    expect(after(w, 'Curl 1', 'Curl 2', 'Dip 1', 'Curl 3')).toEqual({ kind: 'go_on', next: 'Dip' });
    expect(after(w, 'Curl 1', 'Curl 2', 'Dip 1', 'Curl 3', 'Dip 2')).toEqual({ kind: 'finished', next: 'Row', seconds: 180 });
  });

  it('ignores a superset mark on the last exercise', () => {
    const w = newWorkout('2026-10-01', 'Pull', [plan('Row', [null, null], { supersetWithNext: true })]);
    expect(after(w, 'Row 1')).toEqual({ kind: 'rest', seconds: 60 });
  });
});
