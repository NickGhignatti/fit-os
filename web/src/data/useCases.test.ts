import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addMeal, addFood, addPlannedExercise, addSet, deleteSet, newDietPlan, newTrainingPlan, newWorkout, replaceMeals } from '../domain/edit';
import { portionOf, type FoodItem } from '../domain/nutrition';
import type { Stream } from '../domain/repositories';
import {
  addPlannedSetLikeLast,
  addSetLikeLast,
  copyDietDay,
  copyWorkoutTo,
  logPlannedMeal,
  logSet,
  observeCalorieDay,
  observeDailyTargets,
  observeDayAgenda,
  observeTrainingWeeks,
  saveWorkoutAsPlan,
  startPlannedSession,
  toggleSetDone,
} from '../domain/useCases';
import { Tables } from './schema';
import type { Store } from './store';
import { testStore } from './testStore';
import {
  SqlFoodLogRepository,
  SqlProfileRepository,
  SqlTransactionRunner,
  SqlWorkoutRepository,
  sqlDietPlans,
  sqlTrainingPlans,
} from './repositories';

let db: Store;
let n = 0;
const repos = () => ({
  workouts: new SqlWorkoutRepository(db),
  trainingPlans: sqlTrainingPlans(db),
  dietPlans: sqlDietPlans(db),
  foodLog: new SqlFoodLogRepository(db),
  profile: new SqlProfileRepository(db),
  transaction: new SqlTransactionRunner(db),
});

beforeEach(() => {
  db = testStore();
});

const nextWhere = <T>(stream: Stream<T>, accept: (value: T) => boolean): Promise<T> =>
  new Promise((resolve, reject) => {
    const stop = stream.subscribe((value) => {
      if (accept(value)) {
        queueMicrotask(() => stop());
        resolve(value);
      }
    }, reject);
  });

const squat = { name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] };
const chicken: FoodItem = { id: 'crea:1', name: 'Pollo', brand: null, per100g: { kcal: 110, protein: 23, carbs: 0, fat: 1.5 }, servingGrams: null };

// 2026-10-12 is a Monday.
const MONDAY = '2026-10-12';

describe('editing a workout', () => {
  it('adds and removes sets without touching the original', () => {
    const w = newWorkout(MONDAY, 'Legs', [squat]);
    const exerciseId = w.exercises[0]!.id;
    const more = addSet(w, exerciseId, { reps: 5, weight: 105 });
    expect(w.exercises[0]!.sets).toHaveLength(1);
    expect(more.exercises[0]!.sets.map((s) => s.plannedWeight)).toEqual([100, 105]);
    expect(deleteSet(more, more.exercises[0]!.sets[0]!.id).exercises[0]!.sets).toHaveLength(1);
  });
});

describe('starting a planned session', () => {
  it('creates the workout once, even on a double tap', async () => {
    const r = repos();
    const plan = addPlannedExercise(newTrainingPlan('Strength', 'weekly'), 1, squat);
    await r.trainingPlans.save({ ...plan, isActive: true });

    const [a, b] = await Promise.all([startPlannedSession(r, MONDAY, plan.id), startPlannedSession(r, MONDAY, plan.id)]);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    const workouts = await r.workouts.getWorkouts(MONDAY);
    expect(workouts).toHaveLength(1);
    expect(workouts[0]).toMatchObject({ title: 'Strength', planId: plan.id });
  });

  it('turns timed sets of the plan into timed sets of the workout', async () => {
    const r = repos();
    const plank = { name: 'Plank', notes: '', catalogId: null, sets: [{ reps: 1, weight: null, seconds: 45 }] };
    const plan = { ...addPlannedExercise(newTrainingPlan('Core', 'weekly'), 1, plank), isActive: true };
    await r.trainingPlans.save(plan);
    await startPlannedSession(r, MONDAY, plan.id);
    const [w] = await r.workouts.getWorkouts(MONDAY);
    expect(w?.exercises[0]?.sets[0]).toMatchObject({ plannedReps: 1, plannedSeconds: 45, actualSeconds: null });
  });

  it('starts from last time’s weight where the plan gives none', async () => {
    const r = repos();
    const open = { name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: null }] };
    const plan = { ...addPlannedExercise(newTrainingPlan('Strength', 'weekly'), 1, open), isActive: true };
    await r.trainingPlans.save(plan);
    const past = newWorkout('2026-10-05', 'Strength', [{ ...open, sets: [{ reps: 5, weight: 80 }] }]);
    await r.workouts.save({ ...past, exercises: past.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })) });
    await startPlannedSession(r, MONDAY, plan.id);
    const [w] = await r.workouts.getWorkouts(MONDAY);
    expect(w?.exercises[0]?.sets[0]).toMatchObject({ plannedReps: 5, plannedWeight: 80, done: false });
  });

  it('does nothing on a rest day or for a plan that is gone', async () => {
    const r = repos();
    expect(await startPlannedSession(r, MONDAY, 'missing')).toBeNull();
    const plan = addPlannedExercise(newTrainingPlan('Strength', 'weekly'), 1, squat);
    await r.trainingPlans.save({ ...plan, isActive: true });
    expect(await startPlannedSession(r, '2026-10-13', plan.id)).toBeNull(); // Tuesday
  });

  it('starts each active plan separately, so two plans give two workouts the same day', async () => {
    const r = repos();
    const lifting = { ...addPlannedExercise(newTrainingPlan('Lifting', 'daily'), 0, squat), isActive: true };
    const volley = { ...addPlannedExercise(newTrainingPlan('Volleyball', 'daily'), 0, { ...squat, name: 'Pogo jump' }), isActive: true };
    await r.trainingPlans.save(lifting);
    await r.trainingPlans.save(volley);

    const first = await startPlannedSession(r, MONDAY, lifting.id);
    expect(await startPlannedSession(r, MONDAY, volley.id)).not.toBe(first);
    expect((await r.workouts.getWorkouts(MONDAY)).map((w) => [w.title, w.planId])).toEqual([['Lifting', lifting.id], ['Volleyball', volley.id]]);
  });
});

describe('logging sets', () => {
  it('toggles done, filling actuals from the plan, and restores them', async () => {
    const r = repos();
    const w = newWorkout(MONDAY, 'Legs', [squat]);
    await r.workouts.save(w);
    const set = w.exercises[0]!.sets[0]!;

    await toggleSetDone(r, w.id, set);
    const done = (await r.workouts.getWorkout(w.id))!.exercises[0]!.sets[0]!;
    expect(done).toMatchObject({ done: true, actualReps: 5, actualWeight: 100 });

    await toggleSetDone(r, w.id, done);
    expect((await r.workouts.getWorkout(w.id))!.exercises[0]!.sets[0]).toMatchObject({ done: false, actualReps: 5 });
  });

  it('logs edited values, and reports a workout that is gone', async () => {
    const r = repos();
    const w = newWorkout(MONDAY, 'Legs', [squat]);
    await r.workouts.save(w);
    const set = w.exercises[0]!.sets[0]!;
    expect(await logSet(r, w.id, { ...set, done: true, actualReps: 4 })).toBe(true);
    expect((await r.workouts.getWorkout(w.id))!.exercises[0]!.sets[0]).toMatchObject({ actualReps: 4, actualWeight: 100 });
    expect(await logSet(r, 'missing', set)).toBe(false);
  });

  it('adds a set that repeats the last one', async () => {
    const r = repos();
    const w = newWorkout(MONDAY, 'Legs', [{ ...squat, sets: [{ reps: 8, weight: 60 }] }]);
    await r.workouts.save(w);
    await addSetLikeLast(r, w.id, w.exercises[0]!.id);
    expect((await r.workouts.getWorkout(w.id))!.exercises[0]!.sets.map((s) => [s.plannedReps, s.plannedWeight])).toEqual([[8, 60], [8, 60]]);
  });

  it('adds a planned set that repeats the last one, and defaults to 10 reps on an empty exercise', async () => {
    const r = repos();
    const plan = addPlannedExercise(newTrainingPlan('P', 'daily'), 0, { ...squat, sets: [] });
    await r.trainingPlans.save(plan);
    const exerciseId = plan.sessions[0]![0]!.id;
    await addPlannedSetLikeLast(r, plan.id, exerciseId);
    await addPlannedSetLikeLast(r, plan.id, exerciseId);
    expect((await r.trainingPlans.getPlan(plan.id))!.sessions[0]![0]!.sets.map((s) => [s.reps, s.weight])).toEqual([[10, null], [10, null]]);
  });
});

describe('copying', () => {
  it('copies a workout to another day without its results', async () => {
    const r = repos();
    const w = newWorkout(MONDAY, 'Legs', [squat]);
    await r.workouts.save(w);
    await toggleSetDone(r, w.id, w.exercises[0]!.sets[0]!);

    const copyId = await copyWorkoutTo(r, w.id, '2026-10-14');
    const copy = (await r.workouts.getWorkout(copyId!))!;
    expect(copy).toMatchObject({ date: '2026-10-14', title: 'Legs', planId: null });
    expect(copy.exercises[0]!.sets[0]).toMatchObject({ done: false, actualReps: null });
    expect(await copyWorkoutTo(r, 'missing', MONDAY)).toBeNull();
  });

  it('saves a workout as a new inactive daily plan', async () => {
    const r = repos();
    const w = newWorkout(MONDAY, 'Legs', [squat]);
    await r.workouts.save(w);
    const planId = await saveWorkoutAsPlan(r, w.id, 'My legs');
    expect(await r.trainingPlans.getPlan(planId!)).toMatchObject({ name: 'My legs', recurrence: 'daily', isActive: false });
  });

  it('copies a diet day onto other days, replacing them', async () => {
    const r = repos();
    let plan = newDietPlan('Cut', 'weekly');
    const { plan: withMeal, meal } = addMeal(plan, 1, 'Lunch', '13:00');
    plan = addFood(withMeal, meal.id, 'Pollo', '', portionOf(chicken, 150));
    plan = replaceMeals(plan, 2, [{ id: 'x', name: 'Old', time: '', foods: [] }]);
    await r.dietPlans.save(plan);

    await copyDietDay(r, plan.id, 1, new Set([1, 2, 3]));
    const saved = (await r.dietPlans.getPlan(plan.id))!;
    expect(saved.meals[2]!.map((m) => m.name)).toEqual(['Lunch']);
    expect(saved.meals[3]![0]!.foods[0]!.portion!.grams).toBe(150);
    expect(saved.meals[2]![0]!.id).not.toBe(saved.meals[1]![0]!.id);
  });
});

describe('observing', () => {
  it('shows the pending session until it is started, then the workout', async () => {
    const r = repos();
    const plan = { ...addPlannedExercise(newTrainingPlan('Strength', 'weekly'), 1, squat), isActive: true };
    await r.trainingPlans.save(plan);

    const before = await nextWhere(observeDayAgenda(r, MONDAY), (a) => a.hasTrainingPlan);
    expect(before.pendingSessions.map((s) => s.title)).toEqual(['Strength']);
    expect(before.workouts).toHaveLength(0);

    const after = nextWhere(observeDayAgenda(r, MONDAY), (a) => a.workouts.length === 1 && a.pendingSessions.length === 0);
    await startPlannedSession(r, MONDAY, plan.id);
    expect((await after).workouts[0]!.title).toBe('Strength');
  });

  it('shows one pending session per active plan, and none for plans that are off or resting', async () => {
    const r = repos();
    const lifting = { ...addPlannedExercise(newTrainingPlan('Lifting', 'weekly'), 1, squat), isActive: true };
    const volley = { ...addPlannedExercise(newTrainingPlan('Volleyball', 'daily'), 0, squat), isActive: true };
    const off = { ...addPlannedExercise(newTrainingPlan('Not following', 'daily'), 0, squat), isActive: false };
    const tuesdayOnly = { ...addPlannedExercise(newTrainingPlan('Tuesdays', 'weekly'), 2, squat), isActive: true };
    for (const p of [lifting, volley, off, tuesdayOnly]) await r.trainingPlans.save(p);

    const monday = await nextWhere(observeDayAgenda(r, MONDAY), (a) => a.pendingSessions.length === 2);
    expect(monday.pendingSessions.map((s) => s.title)).toEqual(['Lifting', 'Volleyball']);

    const afterStart = nextWhere(observeDayAgenda(r, MONDAY), (a) => a.workouts.length === 1);
    await startPlannedSession(r, MONDAY, lifting.id);
    expect((await afterStart).pendingSessions.map((s) => s.title)).toEqual(['Volleyball']); // only the unstarted one remains
  });

  it('tracks the training week of each active plan on its own', async () => {
    const r = repos();
    const strength = { ...addPlannedExercise(addPlannedExercise(newTrainingPlan('Strength', 'weekly'), 1, squat), 3, squat), isActive: true };
    const volley = { ...addPlannedExercise(addPlannedExercise(newTrainingPlan('Volleyball', 'weekly'), 1, squat), 2, squat), isActive: true };
    await r.trainingPlans.save(strength);
    await r.trainingPlans.save(volley);

    // Monday: Strength is finished, Volleyball is started but not finished.
    const sId = (await startPlannedSession(r, MONDAY, strength.id))!;
    await toggleSetDone(r, sId, (await r.workouts.getWorkout(sId))!.exercises[0]!.sets[0]!);
    await startPlannedSession(r, MONDAY, volley.id);

    const weeks = await nextWhere(observeTrainingWeeks(r, '2026-10-14'), (w) => w.length === 2 && w[0]!.completedCount === 1);
    expect(weeks.map((w) => w.plan.name)).toEqual(['Strength', 'Volleyball']);
    const [s, v] = weeks;
    expect(s!.days.map((d) => [d.date, d.isCompleted, d.isToday])).toEqual([[MONDAY, true, false], ['2026-10-14', false, true]]);
    expect(v!.days.map((d) => [d.date, d.isCompleted])).toEqual([[MONDAY, false], ['2026-10-13', false]]); // Monday not done there
    expect(s!.hasPendingSessionToday).toBe(true); // Wednesday's session is not started
    expect(v!.hasPendingSessionToday).toBe(false); // Volleyball has none on Wednesday
    expect(s!.days.map((d) => d.sets)).toEqual([{ done: 1, total: 1 }, { done: 0, total: 1 }]);
    expect(v!.days.map((d) => d.sets)).toEqual([{ done: 0, total: 1 }, { done: 0, total: 1 }]); // started, then planned
    expect(s!.todaySets).toEqual({ done: 0, total: 1 }); // planned, not started
    expect(v!.todaySets).toBeNull();

    const monday = await nextWhere(observeTrainingWeeks(r, MONDAY), (w) => w.length === 2 && w[0]!.completedCount === 1);
    expect(monday.map((w) => w.todaySets)).toEqual([{ done: 1, total: 1 }, { done: 0, total: 1 }]); // from the started workouts
  });

  it('has no weeks while no plan is active', async () => {
    const r = repos();
    await r.trainingPlans.save(addPlannedExercise(newTrainingPlan('Idle', 'daily'), 0, squat));
    expect(await nextWhere(observeTrainingWeeks(r, MONDAY), () => true)).toEqual([]);
  });

  it('builds the calorie day from the diet plan, extras, and what was eaten', async () => {
    const r = repos();
    const { plan: p1, meal } = addMeal(newDietPlan('Cut', 'daily'), 0, 'Lunch', '');
    await r.dietPlans.save({ ...addFood(p1, meal.id, 'Pollo', '', portionOf(chicken, 200)), isActive: true });

    const planned = await nextWhere(observeCalorieDay(r, MONDAY, ['Breakfast']), (d) => d.hasDietPlan);
    expect(planned.meals.map((m) => [m.name, m.canLogAsPlanned])).toEqual([['Lunch', true]]);
    expect(planned.planned?.kcal).toBe(220);

    expect(await logPlannedMeal(r, MONDAY, planned.meals[0]!.planned!)).toBe(1);
    await r.foodLog.saveDay({
      date: MONDAY,
      entries: [...(await r.foodLog.getDay(MONDAY)).entries, { id: 'z', meal: 'Snack', portion: portionOf(chicken, 100) }],
    });
    const day = await nextWhere(observeCalorieDay(r, MONDAY, []), (d) => d.meals.length === 2);
    expect(day.meals.map((m) => [m.name, m.canLogAsPlanned])).toEqual([['Lunch', false], ['Snack', false]]);
    expect(day.eaten.kcal).toBe(330);
  });

  it('falls back to default meals without a diet', async () => {
    const r = repos();
    const day = await nextWhere(observeCalorieDay(r, MONDAY, ['Breakfast', 'Lunch']), () => true);
    expect(day.meals.map((m) => m.name)).toEqual(['Breakfast', 'Lunch']);
    expect(day.hasDietPlan).toBe(false);
    expect(await logPlannedMeal(r, MONDAY, { id: 'm', name: 'Lunch', time: '', foods: [] })).toBe(0);
  });

  it('computes daily targets from the profile and the latest weigh-in', async () => {
    const r = repos();
    expect(await nextWhere(observeDailyTargets(r.profile, MONDAY), () => true)).toBeNull();
    await r.profile.saveProfile({ sex: 'male', birthDate: '1996-10-12', heightCm: 180, activity: 'moderate', pace: 'maintain', customKcal: null, customProtein: null, customCarbs: null, customFat: null, mealNames: null });
    await r.profile.setWeight('2026-10-01', 82);
    await r.profile.setWeight('2026-10-10', 80);
    const targets = await nextWhere(observeDailyTargets(r.profile, MONDAY), (t) => t !== null);
    expect(targets!.nutrients.kcal).toBeCloseTo((10 * 80 + 6.25 * 180 - 5 * 30 + 5) * 1.55);
    expect(targets!.isCustom).toBe(false);
  });
});
