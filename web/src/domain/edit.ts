import { asWeek, mealsOnDay, sameNamed, type DietPlan, type Meal, type PlannedFood } from './diet';
import { newId } from './id';
import type { Portion } from './nutrition';
import { inClockOrder } from './mealTime';
import { daysOf, type LocalDate, type PlanDay, type Recurrence } from './plan';
import { plannedToPlan, sessionOnDay, type PlannedExercise, type PlannedSet, type TrainingPlan } from './trainingPlan';
import { isWorkingSet, kindOf, secondsOf, type Exercise, type ExercisePlan, type ExerciseSet, type Progression, type SetPlan, type Workout } from './workout';

/**
 * Edits are pure functions: they take an aggregate and return the changed one, never mutating.
 * A use case loads the aggregate, applies edits, and saves it. New items get fresh ids.
 */

// ---- Workouts ---------------------------------------------------------------

const setFromPlan = (s: SetPlan): ExerciseSet => ({
  id: newId(),
  plannedReps: s.reps,
  plannedWeight: s.weight,
  actualReps: null,
  actualWeight: null,
  plannedSeconds: secondsOf(s),
  actualSeconds: null,
  kind: kindOf(s),
  rir: null,
  done: false,
  note: '',
});

const exerciseFromPlan = (p: ExercisePlan): Exercise => ({
  id: newId(),
  name: p.name,
  notes: p.notes,
  catalogId: p.catalogId,
  restSeconds: p.restSeconds ?? null,
  restAfterSeconds: p.restAfterSeconds ?? null,
  supersetWithNext: p.supersetWithNext ?? false,
  sets: p.sets.map(setFromPlan),
});

/** A workout on [date], optionally pre-filled with [exercises] from the plan [planId]. */
export const newWorkout = (
  date: LocalDate,
  title: string,
  exercises: readonly ExercisePlan[] = [],
  planId: string | null = null,
): Workout => ({ id: newId(), date, title, planId, exercises: exercises.map(exerciseFromPlan), elapsedMs: 0, runningSince: null });

export const renameWorkout = (w: Workout, title: string): Workout => ({ ...w, title });

/** Appends an exercise at the end of the workout. */
export const addExercise = (w: Workout, exercise: ExercisePlan): Workout => ({
  ...w,
  exercises: [...w.exercises, exerciseFromPlan(exercise)],
});

const mapExercise = (w: Workout, id: string, f: (e: Exercise) => Exercise): Workout => ({
  ...w,
  exercises: w.exercises.map((e) => (e.id === id ? f(e) : e)),
});

/** What the exercise dialog edits, in a workout and in a plan alike. */
export interface ExerciseDetails {
  readonly name: string;
  readonly notes: string;
  readonly restSeconds: number | null;
  readonly restAfterSeconds: number | null;
  readonly supersetWithNext: boolean;
}

export const updateExercise = (w: Workout, id: string, details: ExerciseDetails): Workout =>
  mapExercise(w, id, (e) => ({ ...e, ...details }));

export const deleteExercise = (w: Workout, id: string): Workout => ({
  ...w,
  exercises: w.exercises.filter((e) => e.id !== id),
});

/** Appends a set at the end of the exercise. */
export const addSet = (w: Workout, exerciseId: string, set: SetPlan): Workout =>
  mapExercise(w, exerciseId, (e) => ({ ...e, sets: [...e.sets, setFromPlan(set)] }));

/** Replaces the set that has the same id, wherever it is. */
export const updateSet = (w: Workout, set: ExerciseSet): Workout => ({
  ...w,
  exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === set.id ? set : s)) })),
});

export const deleteSet = (w: Workout, setId: string): Workout => ({
  ...w,
  exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) })),
});

// ---- Training plans ---------------------------------------------------------

const plannedSetFrom = (s: SetPlan): PlannedSet => ({ id: newId(), reps: s.reps, weight: s.weight, seconds: secondsOf(s), kind: kindOf(s) });

const plannedExerciseFrom = (p: ExercisePlan): PlannedExercise => ({
  id: newId(),
  name: p.name,
  notes: p.notes,
  catalogId: p.catalogId,
  restSeconds: p.restSeconds ?? null,
  restAfterSeconds: p.restAfterSeconds ?? null,
  supersetWithNext: p.supersetWithNext ?? false,
  progression: p.progression ?? null,
  sets: p.sets.map(plannedSetFrom),
});

/** An inactive plan pre-filled with [sessions]. */
export const newTrainingPlan = (
  name: string,
  recurrence: Recurrence,
  sessions: Readonly<Record<number, readonly ExercisePlan[]>> = {},
): TrainingPlan => ({
  id: newId(),
  name,
  recurrence,
  isActive: false,
  sessions: Object.fromEntries(Object.entries(sessions).map(([day, list]) => [day, list.map(plannedExerciseFrom)])),
});

export const renamePlan = <P extends { readonly name: string }>(plan: P, name: string): P => ({ ...plan, name });

const mapSessions = (plan: TrainingPlan, f: (exercises: readonly PlannedExercise[]) => readonly PlannedExercise[]): TrainingPlan => ({
  ...plan,
  sessions: Object.fromEntries(Object.entries(plan.sessions).map(([day, list]) => [day, f(list)])),
});

/** Appends an exercise at the end of [day]'s session. */
export const addPlannedExercise = (plan: TrainingPlan, day: PlanDay, exercise: ExercisePlan): TrainingPlan => ({
  ...plan,
  sessions: { ...plan.sessions, [day]: [...(plan.sessions[day] ?? []), plannedExerciseFrom(exercise)] },
});

/** Replaces everything planned on the days [to] with copies of [from]'s exercises. */
export const copySession = (plan: TrainingPlan, from: PlanDay, to: readonly PlanDay[]): TrainingPlan => ({
  ...plan,
  sessions: {
    ...plan.sessions,
    ...Object.fromEntries(to.map((day) => [day, sessionOnDay(plan, from).map((e) => plannedExerciseFrom(plannedToPlan(e)))])),
  },
});

/** What a plan's exercise can change; a progression belongs to plans only. */
export type PlannedDetails = ExerciseDetails & { readonly progression: Progression | null };

/** Changes the given details; what is left out stays as it is. */
export const updatePlannedExercise = (plan: TrainingPlan, id: string, details: Partial<PlannedDetails>): TrainingPlan =>
  mapSessions(plan, (list) => list.map((e) => (e.id === id ? { ...e, ...details } : e)));

/** Swaps everything about the exercise for [exercise], in the same place. */
export const replacePlannedExercise = (plan: TrainingPlan, id: string, exercise: ExercisePlan): TrainingPlan =>
  mapSessions(plan, (list) => list.map((e) => (e.id === id ? { ...plannedExerciseFrom(exercise), id } : e)));

export const deletePlannedExercise = (plan: TrainingPlan, id: string): TrainingPlan =>
  mapSessions(plan, (list) => list.filter((e) => e.id !== id));

/** Gives every working set of the exercise the same load; null for bodyweight. Warm-ups and drops keep theirs. */
export const setPlannedLoad = (plan: TrainingPlan, exerciseId: string, weight: number | null): TrainingPlan =>
  mapSessions(plan, (list) =>
    list.map((e) => (e.id === exerciseId ? { ...e, sets: e.sets.map((s) => (isWorkingSet(s) ? { ...s, weight } : s)) } : e)),
  );

/** The rests to give every exercise of the plan; what is left out stays as it is. */
export interface PlanRests {
  readonly restSeconds?: number | null;
  readonly restAfterSeconds?: number | null;
}

export const setPlannedRests = (plan: TrainingPlan, rests: PlanRests): TrainingPlan =>
  mapSessions(plan, (list) => list.map((e) => ({ ...e, ...rests })));

// ---- Diet plans -------------------------------------------------------------

/** An empty, inactive diet plan. */
export const newDietPlan = (name: string): DietPlan => ({ id: newId(), name, recurrence: 'daily', isActive: false, meals: {} });

export const newMeal = (name: string, time = ''): Meal => ({ id: newId(), name, time, foods: [] });

const mapMeals = (plan: DietPlan, f: (meals: readonly Meal[]) => readonly Meal[]): DietPlan => ({
  ...plan,
  meals: Object.fromEntries(Object.entries(plan.meals).map(([day, list]) => [day, f(list)])),
});

const mapMeal = (plan: DietPlan, mealId: string, f: (m: Meal) => Meal): DietPlan =>
  mapMeals(plan, (list) => list.map((m) => (m.id === mealId ? f(m) : m)));

/**
 * Puts the meal on exactly [days], new or in place of the one with its id; no days removes it. A day
 * has one meal of each name, so there it replaces another with the same name.
 */
export const putMeal = (plan: DietPlan, meal: Meal, days: readonly PlanDay[]): DietPlan => {
  const week = asWeek(plan);
  const on = (day: PlanDay): readonly Meal[] => {
    const meals = mealsOnDay(week, day);
    if (!days.includes(day)) return meals.filter((m) => m.id !== meal.id);
    const kept = meals.filter((m) => !sameNamed(m, meal));
    return inClockOrder(kept.some((m) => m.id === meal.id) ? kept.map((m) => (m.id === meal.id ? meal : m)) : [...kept, meal]);
  };
  return { ...week, meals: Object.fromEntries(daysOf('weekly').map((d) => [d, on(d)])) };
};

/** Gives [days] their own copy of the meal, to change apart from its other days. */
export const splitMeal = (plan: DietPlan, meal: Meal, days: readonly PlanDay[]): { plan: DietPlan; meal: Meal } => {
  const copy: Meal = { ...meal, id: newId(), foods: meal.foods.map((f) => ({ ...f, id: newId() })) };
  return { plan: putMeal(plan, copy, days), meal: copy };
};

/** Appends a food at the end of the meal; with a [portion], its nutrition counts. */
export const addFood = (plan: DietPlan, mealId: string, name: string, quantity: string, portion: Portion | null = null): DietPlan => {
  const food: PlannedFood = { id: newId(), name, quantity, portion }; // the same on every day of the meal
  return mapMeal(plan, mealId, (m) => ({ ...m, foods: [...m.foods, food] }));
};

export const updateFood = (plan: DietPlan, foodId: string, name: string, quantity: string, portion: Portion | null = null): DietPlan =>
  mapMeals(plan, (list) =>
    list.map((m) => ({ ...m, foods: m.foods.map((f) => (f.id === foodId ? { ...f, name, quantity, portion } : f)) })),
  );

export const deleteFood = (plan: DietPlan, foodId: string): DietPlan =>
  mapMeals(plan, (list) => list.map((m) => ({ ...m, foods: m.foods.filter((f) => f.id !== foodId) })));
