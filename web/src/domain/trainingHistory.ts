import type { ExerciseInfo, Muscle } from './catalog';
import { addDays, mondayOnOrBefore, type LocalDate } from './plan';
import { beatsBest, bestOf, exerciseKey, isBetter, type ProgressEntry } from './progress';
import { actualSecondsOf, isWorkingSet, kindOf, plannedSecondsOf, secondsOf, type Exercise, type ExercisePlan, type ExerciseSet, type SetPlan, type Workout } from './workout';

/** What past workouts say about training. Everything is worked out from the logged sets; nothing extra is stored. */

/** Earlier than any workout: the start of "the whole history". */
export const FIRST_DAY: LocalDate = '0000-01-01';

type Named = Pick<Exercise, 'name' | 'catalogId'>;
const keyOf = (e: Named): string => exerciseKey(e.name, e.catalogId);

/** What a done set really was: what was logged, else what was planned. */
const performed = (s: ExerciseSet) => ({
  reps: s.actualReps ?? s.plannedReps,
  weight: s.actualWeight ?? s.plannedWeight,
  seconds: actualSecondsOf(s) ?? plannedSecondsOf(s),
});

/**
 * A set as a measurement: a timed set by how long it was held, a loaded one by its weight, any
 * other by its reps. Null when no rep was done, and for warm-ups.
 */
export const resultOfSet = (date: LocalDate, exercise: Exercise, set: ExerciseSet): ProgressEntry | null => {
  const { reps, weight, seconds } = performed(set);
  if (reps <= 0 || kindOf(set) === 'warmup') return null;
  const measured = seconds !== null ? { metric: 'hold' as const, value: seconds, reps: null }
    : weight !== null && weight > 0 ? { metric: 'weight' as const, value: weight, reps }
    : { metric: 'reps' as const, value: reps, reps: null };
  return { id: set.id, exerciseKey: keyOf(exercise), exerciseName: exercise.name, catalogId: exercise.catalogId, ...measured, date, note: set.note };
};

/** The best done set of each exercise in each workout, per kind of measurement. */
export const resultsOf = (workouts: readonly Workout[]): TrackedEntry[] =>
  workouts.flatMap((w) => {
    const best = new Map<string, TrackedEntry>();
    for (const e of w.exercises) {
      for (const s of e.sets) {
        const result = s.done ? resultOfSet(w.date, e, s) : null;
        if (!result) continue;
        const key = `${result.metric} ${result.exerciseKey}`;
        const previous = best.get(key);
        if (!previous || isBetter(result, previous)) best.set(key, { ...result, workoutId: w.id });
      }
    }
    return [...best.values()];
  });

/** A measurement and where it comes from: logged by hand, or read from a workout's sets (then it can't be edited here). */
export interface TrackedEntry extends ProgressEntry {
  /** Null when logged by hand. */
  readonly workoutId: string | null;
}

const sameResult = (e: ProgressEntry): string => [e.exerciseKey, e.metric, e.date, e.value, e.reps].join(' ');

/** What was logged by hand together with what workouts show, leaving out results already logged. */
export const withResults = (logged: readonly ProgressEntry[], results: readonly TrackedEntry[]): TrackedEntry[] => {
  const known = new Set(logged.map(sameResult));
  return [
    ...logged.map((e) => ({ ...e, workoutId: null })),
    ...results.filter((r) => !known.has(sameResult(r))),
  ];
};

/** Whether [candidate] beats every earlier result and every other set of its own session. */
export const isNewBest = (candidate: ProgressEntry, earlier: readonly ProgressEntry[], sameSession: readonly ProgressEntry[]): boolean =>
  bestOf(earlier, candidate.metric) !== undefined && beatsBest(candidate, [...earlier, ...sameSession]);

export interface LastTime {
  readonly date: LocalDate;
  readonly sets: readonly { readonly reps: number; readonly weight: number | null; readonly seconds: number | null }[];
}

/** The working sets done of [exercise] on the latest day before [before] that has any. */
export const lastTimeOf = (workouts: readonly Workout[], exercise: Named, before: LocalDate): LastTime | null => {
  const key = keyOf(exercise);
  return workouts.reduce<LastTime | null>((last, w) => {
    if (w.date >= before || (last && w.date <= last.date)) return last;
    const sets = w.exercises.filter((e) => keyOf(e) === key).flatMap((e) => e.sets.filter((s) => s.done && isWorkingSet(s)).map(performed));
    return sets.length > 0 ? { date: w.date, sets } : last;
  }, null);
};

/**
 * The working sets of [plan] for its next session, after the [last] one. The plan's weights are
 * where a progression starts; from then on each session builds on what was really lifted.
 */
const progressed = (plan: ExercisePlan, last: LastTime['sets']): readonly SetPlan[] => {
  const working = plan.sets.filter(isWorkingSet);
  const lastOf = (i: number) => last[i] ?? last.at(-1)!;
  const { progression } = plan;
  if (!progression || working.some((s) => secondsOf(s) !== null)) {
    return working.map((s, i) => ({ ...s, weight: s.weight ?? lastOf(i).weight }));
  }
  const { stepKg, topReps } = progression;
  const goal = (s: SetPlan) => Math.max(topReps ?? 0, s.reps);
  if (last.length >= working.length && working.every((s, i) => lastOf(i).reps >= goal(s))) {
    return working.map((s, i) => ({ ...s, weight: (lastOf(i).weight ?? 0) + stepKg }));
  }
  return working.map((s, i) => ({
    ...s, weight: lastOf(i).weight, reps: topReps === null ? s.reps : Math.min(goal(s), Math.max(s.reps, lastOf(i).reps + 1)),
  }));
};

/** A plan's exercises for the session of [date]: open weights filled in from last time, progressions applied. */
export const nextSession = (plans: readonly ExercisePlan[], workouts: readonly Workout[], date: LocalDate): ExercisePlan[] =>
  plans.map((plan) => {
    const last = lastTimeOf(workouts, plan, date);
    if (!last) return plan;
    const working = [...progressed(plan, last.sets)];
    return { ...plan, sets: plan.sets.map((s) => (isWorkingSet(s) ? working.shift()! : s)) };
  });

/** Kilograms moved by the done sets, warm-ups aside: weight times reps. */
export const volumeOf = (workout: Workout): number =>
  workout.exercises.flatMap((e) => e.sets).filter((s) => s.done && kindOf(s) !== 'warmup').reduce((kg, s) => {
    const { reps, weight } = performed(s);
    return kg + reps * (weight ?? 0);
  }, 0);

/** Weeks in a row with training, up to this one. The current week counts once trained, and breaks nothing before. */
export const weekStreak = (dates: readonly LocalDate[], today: LocalDate): number => {
  const weeks = new Set(dates.map(mondayOnOrBefore));
  let week = mondayOnOrBefore(today);
  if (!weeks.has(week)) week = addDays(week, -7);
  let streak = 0;
  for (; weeks.has(week); week = addDays(week, -7)) streak += 1;
  return streak;
};

export interface TrainingStats {
  readonly sessions: number;
  readonly thisMonth: number;
  /** Weeks in a row with training. */
  readonly streak: number;
}

/** Totals over workouts with at least one done set. */
export const trainingStats = (workouts: readonly Workout[], today: LocalDate): TrainingStats => {
  const trained = workouts.filter((w) => w.exercises.some((e) => e.sets.some((s) => s.done)));
  return {
    sessions: trained.length,
    thisMonth: trained.filter((w) => w.date.slice(0, 7) === today.slice(0, 7)).length,
    streak: weekStreak(trained.map((w) => w.date), today),
  };
};

/** Kilograms moved in each of the last [weeks] weeks, the current one last. */
export const volumePerWeek = (workouts: readonly Workout[], today: LocalDate, weeks: number): { readonly monday: LocalDate; readonly kg: number }[] => {
  const kg = new Map<LocalDate, number>();
  for (const w of workouts) kg.set(mondayOnOrBefore(w.date), (kg.get(mondayOnOrBefore(w.date)) ?? 0) + volumeOf(w));
  return Array.from({ length: weeks }, (_, i) => addDays(mondayOnOrBefore(today), 7 * (i + 1 - weeks))).map((monday) => ({ monday, kg: kg.get(monday) ?? 0 }));
};

export type MuscleLookup = ReadonlyMap<string, Pick<ExerciseInfo, 'primaryMuscles' | 'secondaryMuscles'>>;

/** Working sets done per muscle: one for each main muscle, half for the others. Exercises missing from the library are left out. */
export const setsPerMuscle = (workouts: readonly Workout[], library: MuscleLookup): Map<Muscle, number> => {
  const sets = new Map<Muscle, number>();
  const add = (muscle: Muscle, n: number) => { if (n > 0) sets.set(muscle, (sets.get(muscle) ?? 0) + n); };
  for (const e of workouts.flatMap((w) => w.exercises)) {
    const info = e.catalogId === null ? undefined : library.get(e.catalogId);
    const done = e.sets.filter((s) => s.done && isWorkingSet(s)).length;
    info?.primaryMuscles.forEach((m) => add(m, done));
    info?.secondaryMuscles.forEach((m) => add(m, done / 2));
  }
  return sets;
};
