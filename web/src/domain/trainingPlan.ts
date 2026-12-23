import { addDays, daysOf, planDayOn, type LocalDate, type PlanDay, type Recurrence } from './plan';
import { exerciseKey } from './progress';
import { kindOf, secondsOf, type ExercisePlan, type Progression, type SetKind, type SetPlan, type Workout } from './workout';

/** An exercise stored in a plan; unlike [ExercisePlan] it has ids, so it can be edited in place. */
export interface PlannedSet {
  readonly id: string;
  readonly reps: number;
  /** Kilograms; null means bodyweight / not applicable. */
  readonly weight: number | null;
  /** Seconds each rep lasts for a timed set; see [SetPlan.seconds]. Read it through [secondsOf]. */
  readonly seconds?: number | null;
  /** Read it through [kindOf]. */
  readonly kind?: SetKind | null;
}

export interface PlannedExercise {
  readonly id: string;
  readonly name: string;
  readonly notes: string;
  readonly sets: readonly PlannedSet[];
  /** The catalogue exercise this one is, if picked from it. */
  readonly catalogId: string | null;
  /** Seconds to rest after each set; see [Exercise.restSeconds]. */
  readonly restSeconds: number | null;
  /** Seconds to rest after the exercise; see [Exercise.restAfterSeconds]. */
  readonly restAfterSeconds: number | null;
  /** See [Exercise.supersetWithNext]. */
  readonly supersetWithNext?: boolean;
  readonly progression?: Progression | null;
}

/** A workout routine: one session repeated every day, or a session per weekday. */
export interface TrainingPlan {
  readonly id: string;
  readonly name: string;
  readonly recurrence: Recurrence;
  readonly isActive: boolean;
  /** Exercises per plan day; a day without any is a rest day. Keys are PlanDay values. */
  readonly sessions: Readonly<Record<number, readonly PlannedExercise[]>>;
}

const DAYS_AHEAD = 6;

export const sessionOnDay = (plan: TrainingPlan, day: PlanDay): readonly PlannedExercise[] =>
  plan.sessions[day] ?? [];

export const sessionOn = (plan: TrainingPlan, date: LocalDate): readonly PlannedExercise[] =>
  sessionOnDay(plan, planDayOn(plan.recurrence, date));

/** The first session from [date] on, [date] included, looking a week ahead; empty if the plan has none. */
export const nextSessionFrom = (plan: TrainingPlan, date: LocalDate): readonly PlannedExercise[] => {
  for (let i = 0; i <= DAYS_AHEAD; i++) {
    const session = sessionOn(plan, addDays(date, i));
    if (session.length > 0) return session;
  }
  return [];
};

/** The days with something to do, in week order. */
export const trainingDays = (plan: TrainingPlan): PlanDay[] =>
  daysOf(plan.recurrence).filter((d) => sessionOnDay(plan, d).length > 0);

const setToPlan = (s: PlannedSet): SetPlan => ({ reps: s.reps, weight: s.weight, seconds: secondsOf(s), kind: kindOf(s) });

export const plannedToPlan = (e: PlannedExercise): ExercisePlan => ({
  name: e.name,
  notes: e.notes,
  sets: e.sets.map(setToPlan),
  catalogId: e.catalogId,
  restSeconds: e.restSeconds ?? null,
  restAfterSeconds: e.restAfterSeconds ?? null,
  supersetWithNext: e.supersetWithNext ?? false,
  progression: e.progression ?? null,
});

/**
 * The other days training the same workout as [day], which is having at least half of the exercises
 * in common, that no longer match it exactly.
 */
export const daysToSync = (plan: TrainingPlan, day: PlanDay): PlanDay[] => {
  const keys = (d: PlanDay) => new Set(sessionOnDay(plan, d).map((e) => exerciseKey(e.name, e.catalogId)));
  const content = (d: PlanDay) => JSON.stringify(sessionOnDay(plan, d).map(plannedToPlan));
  const own = keys(day);
  return trainingDays(plan).filter((d) => {
    const other = keys(d);
    const shared = [...own].filter((k) => other.has(k)).length;
    return d !== day && shared * 2 >= Math.max(own.size, other.size) && content(d) !== content(day);
  });
};

/** A session the active plan asks for, not yet turned into a workout that can be logged. */
export interface PendingSession {
  readonly planId: string;
  readonly title: string;
  readonly exercises: readonly ExercisePlan[];
}

/** The plan's session for [date], unless it is a rest day or a workout was already started from it. */
export const pendingSessionOn = (
  plan: TrainingPlan,
  date: LocalDate,
  dayWorkouts: readonly Workout[],
): PendingSession | null => {
  const session = sessionOn(plan, date);
  if (session.length === 0 || dayWorkouts.some((w) => w.planId === plan.id)) return null;
  return { planId: plan.id, title: plan.name, exercises: session.map(plannedToPlan) };
};
