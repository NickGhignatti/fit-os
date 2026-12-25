import { eaten, type FoodLogDay } from './foodLog';
import { addDays, mondayOnOrBefore, type LocalDate } from './plan';
import { isBetter, normalize, type Metric, type ProgressEntry } from './progress';
import { resultOfSet, resultsOf, volumeOf, withResults } from './trainingHistory';
import { doneSetsOf, type Workout } from './workout';

/** Medals are worked out from what was logged; nothing extra is stored. How to earn them is kept from the user on purpose. */

export interface History {
  /** Results logged by hand. */
  readonly progress: readonly ProgressEntry[];
  readonly workouts: readonly Workout[];
  /** Oldest first. */
  readonly food: readonly FoodLogDay[];
}

/** The history as it was at the end of [date]. */
export const until = (h: History, date: LocalDate): History => ({
  progress: h.progress.filter((e) => e.date <= date),
  workouts: h.workouts.filter((w) => w.date <= date),
  food: h.food.filter((d) => d.date <= date),
});

export const TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond'] as const;
export type Tier = (typeof TIERS)[number];

/** The ways a lift is written: catalogue exercises, and names people type for their own. */
interface Lift { readonly ids: readonly string[]; readonly names: readonly string[] }

const BENCH: Lift = {
  ids: ['Barbell_Bench_Press_-_Medium_Grip', 'Bench_Press_-_Powerlifting', 'Wide-Grip_Barbell_Bench_Press', 'Close-Grip_Barbell_Bench_Press'],
  names: ['bench press', 'bench', 'barbell bench press', 'panca', 'panca piana'],
};
const SQUAT: Lift = {
  ids: ['Barbell_Squat', 'Barbell_Full_Squat', 'Olympic_Squat', 'Wide_Stance_Barbell_Squat', 'Narrow_Stance_Squats', 'Front_Barbell_Squat', 'Box_Squat'],
  names: ['squat', 'back squat', 'front squat', 'barbell squat', 'squat con bilanciere'],
};
const DEADLIFT: Lift = {
  ids: ['Barbell_Deadlift', 'Sumo_Deadlift', 'Deficit_Deadlift', 'Axle_Deadlift'],
  names: ['deadlift', 'sumo deadlift', 'barbell deadlift', 'stacco', 'stacco da terra', 'stacco sumo'],
};
const LONG_JUMP: Lift = {
  ids: ['Standing_Long_Jump'],
  names: ['standing long jump', 'long jump', 'broad jump', 'standing broad jump', 'salto in lungo', 'salto in lungo da fermo'],
};
const VERTICAL_JUMP: Lift = {
  ids: [], names: ['vertical jump', 'standing vertical jump', 'countermovement jump', 'cmj', 'salto verticale', 'salto verticale da fermo'],
};
const PULL_UP: Lift = {
  ids: ['Pullups', 'Chin-Up', 'V-Bar_Pullup', 'Wide-Grip_Rear_Pull-Up', 'Mixed_Grip_Chin'],
  names: ['pull up', 'pull ups', 'pullup', 'pullups', 'chin up', 'chin ups', 'trazioni', 'trazioni alla sbarra'],
};
const PUSH_UP: Lift = {
  ids: ['Pushups', 'Push-Up_Wide', 'Push-Ups_-_Close_Triceps_Position', 'Push-Ups_With_Feet_Elevated'],
  names: ['push up', 'push ups', 'pushup', 'pushups', 'piegamenti', 'flessioni', 'piegamenti sulle braccia'],
};
const PLANK: Lift = { ids: ['Plank'], names: ['plank'] };

const isLift = (lift: Lift, e: ProgressEntry): boolean =>
  (e.catalogId !== null && lift.ids.includes(e.catalogId)) || lift.names.includes(normalize(e.exerciseName));

const most = (numbers: Iterable<number>): number => { let m = 0; for (const n of numbers) if (n > m) m = n; return m; };

/** What the medals look at, gathered once. */
interface Facts {
  /** Every result: each done set, not only the best of a workout, as the heaviest is not always the "strongest". */
  readonly results: readonly ProgressEntry[];
  readonly trainedDays: readonly LocalDate[];
  readonly foodDays: readonly LocalDate[];
  readonly workouts: readonly Workout[];
}

const best = (lift: Lift, metric: Metric) => ({ results }: Facts): number =>
  most(results.filter((e) => e.metric === metric && isLift(lift, e)).map((e) => e.value));
/** Most reps in one go; with added weight they count just the same. */
const bestReps = (lift: Lift) => ({ results }: Facts): number =>
  most(results.filter((e) => isLift(lift, e)).map((e) => (e.metric === 'reps' ? e.value : e.metric === 'weight' ? e.reps ?? 1 : 0)));

const longestWeekStreak = ({ trainedDays }: Facts): number => {
  const weeks = new Set(trainedDays.map(mondayOnOrBefore));
  const lengths = new Map<LocalDate, number>();
  for (const week of [...weeks].sort()) lengths.set(week, (lengths.get(addDays(week, -7)) ?? 0) + 1);
  return most(lengths.values());
};

const heaviestWeek = ({ workouts }: Facts): number => {
  const weeks = new Map<LocalDate, number>();
  for (const w of workouts) weeks.set(mondayOnOrBefore(w.date), (weeks.get(mondayOnOrBefore(w.date)) ?? 0) + volumeOf(w));
  return most(weeks.values());
};

/** What the number of a medal is. */
export type MedalUnit = 'weight' | 'length' | 'reps' | 'hold' | 'weeks' | 'workouts' | 'volume' | 'days';

interface MedalRule {
  readonly unit: MedalUnit;
  /** What each of [TIERS] asks for. */
  readonly goals: readonly [number, number, number, number, number];
  readonly measure: (facts: Facts) => number;
}

const RULES = {
  gymBro: { unit: 'weight', goals: [60, 80, 100, 120, 140], measure: best(BENCH, 'weight') },
  backbone: { unit: 'weight', goals: [80, 110, 140, 170, 200], measure: best(SQUAT, 'weight') },
  crane: { unit: 'weight', goals: [100, 140, 180, 220, 250], measure: best(DEADLIFT, 'weight') },
  raptor: { unit: 'length', goals: [200, 240, 275, 310, 350], measure: best(LONG_JUMP, 'length') },
  zeroGravity: { unit: 'length', goals: [40, 50, 60, 70, 80], measure: best(VERTICAL_JUMP, 'length') },
  monkey: { unit: 'reps', goals: [5, 10, 15, 20, 30], measure: bestReps(PULL_UP) },
  piston: { unit: 'reps', goals: [20, 35, 50, 75, 100], measure: bestReps(PUSH_UP) },
  statue: { unit: 'hold', goals: [60, 120, 180, 240, 300], measure: best(PLANK, 'hold') },
  metronome: { unit: 'weeks', goals: [4, 12, 26, 52, 104], measure: longestWeekStreak },
  veteran: { unit: 'workouts', goals: [10, 50, 100, 250, 500], measure: ({ workouts }) => workouts.length },
  heavyweight: { unit: 'volume', goals: [5_000, 10_000, 20_000, 30_000, 50_000], measure: heaviestWeek },
  logbook: { unit: 'days', goals: [7, 30, 100, 200, 365], measure: ({ foodDays }) => foodDays.length },
} satisfies Record<string, MedalRule>;

/** "myth" has no rule of its own: it is as good as the least of all the others. */
export type MedalId = keyof typeof RULES | 'myth';

export interface Medal {
  readonly id: MedalId;
  /** Null until it is earned. */
  readonly tier: Tier | null;
  /** What earned it, to show once it is earned. */
  readonly result: { readonly unit: MedalUnit; readonly value: number } | null;
}

/** How many tiers are reached, from 0 to all of [TIERS]. */
export const rankOf = (tier: Tier | null | undefined): number => (tier ? TIERS.indexOf(tier) + 1 : 0);

const trainedWorkouts = (h: History): Workout[] => h.workouts.filter((w) => doneSetsOf(w) > 0);
const loggedDays = (h: History): FoodLogDay[] => h.food.filter((d) => d.entries.length > 0);

export const medalsOf = (h: History): Medal[] => {
  const workouts = trainedWorkouts(h);
  const facts: Facts = {
    workouts,
    trainedDays: workouts.map((w) => w.date),
    foodDays: loggedDays(h).map((d) => d.date),
    results: [
      ...h.progress,
      ...workouts.flatMap((w) => w.exercises.flatMap((e) => e.sets.flatMap((s) => (s.done ? resultOfSet(w.date, e, s) ?? [] : [])))),
    ],
  };
  const medals = (Object.entries(RULES) as [keyof typeof RULES, MedalRule][]).map(([id, rule]): Medal => {
    const value = rule.measure(facts);
    const rank = rule.goals.filter((goal) => value >= goal).length;
    return { id, tier: TIERS[rank - 1] ?? null, result: rank > 0 ? { unit: rule.unit, value } : null };
  });
  return [...medals, { id: 'myth', tier: TIERS[Math.min(...medals.map((m) => rankOf(m.tier))) - 1] ?? null, result: null }];
};

/** The results that beat an earlier best, oldest first. The first result of an exercise beats nothing. */
export const recordsBroken = (h: History): ProgressEntry[] => {
  const bests = new Map<string, ProgressEntry>();
  return withResults(h.progress, resultsOf(h.workouts))
    .sort((a, b) => a.date.localeCompare(b.date))
    .filter((e) => {
      const key = `${e.metric} ${e.exerciseKey}`;
      const before = bests.get(key);
      if (before && !isBetter(e, before)) return false;
      bests.set(key, e);
      return before !== undefined;
    });
};

/** Calories and protein of an average day with food logged; null without any. */
export const averageDay = (days: readonly FoodLogDay[]): { readonly days: number; readonly kcal: number; readonly protein: number } | null => {
  const logged = days.filter((d) => d.entries.length > 0);
  if (logged.length === 0) return null;
  const totals = logged.map((d) => eaten(d.entries));
  const mean = (pick: (n: (typeof totals)[number]) => number) => totals.reduce((sum, n) => sum + pick(n), 0) / logged.length;
  return { days: logged.length, kcal: mean((n) => n.kcal), protein: mean((n) => n.protein) };
};
