import { MUSCLES, type Muscle } from './catalog';
import { averageDay, medalsOf, rankOf, recordsBroken, until, type History, type Medal } from './medals';
import { addDays, mondayOnOrBefore, type LocalDate } from './plan';
import type { ProgressEntry } from './progress';
import { setsPerMuscle, volumeOf, type MuscleLookup } from './trainingHistory';
import { doneSetsOf, stopwatchOf, type Workout } from './workout';

/**
 * Points, levels and the challenge of the week, worked out from what was logged. Points reward
 * training and logging, never eating less, losing weight or skipping rest days.
 */

const TRAINED_DAY = 50;
/** Training more days than this in a week earns nothing more: rest is part of the plan. */
const MAX_TRAINED_DAYS = 5;
const RECORD = 30;
const FOOD_DAY = 10;
const CHALLENGE = 100;
/** Points of a medal by tiers reached, from none to diamond. */
const MEDAL = [0, 50, 150, 400, 800, 1500] as const;

export const TITLES = ['benchwarmer', 'rookie', 'starter', 'captain', 'champion', 'legend'] as const;
export type Title = (typeof TITLES)[number];
/** The level each of [TITLES] starts at. */
const TITLE_LEVELS = [1, 3, 5, 9, 13, 20] as const;

const LEVEL_STEP = 100;

export interface Level {
  readonly number: number;
  readonly title: Title;
  /** The points this level starts at, and the ones the next asks for. */
  readonly from: number;
  readonly next: number;
}

/** Each level takes more points than the one before: 100, 400, 900, 1600… */
export const levelOf = (points: number): Level => {
  const number = Math.floor(Math.sqrt(points / LEVEL_STEP)) + 1;
  return {
    number,
    title: TITLES[TITLE_LEVELS.filter((l) => l <= number).length - 1]!,
    from: LEVEL_STEP * (number - 1) ** 2,
    next: LEVEL_STEP * number ** 2,
  };
};

export type Challenge = { readonly goal: number; readonly done: number } & (
  | { readonly kind: 'days' | 'food' | 'record' }
  | { readonly kind: 'muscle'; readonly muscle: Muscle }
);

const CHALLENGE_KINDS = ['days', 'muscle', 'food', 'record'] as const;
const MUSCLE_SETS = 6;
const FOOD_DAYS = 5;
const WEEK_MS = 7 * 86_400_000;

interface Week {
  readonly workouts: Workout[];
  readonly trainedDays: Set<LocalDate>;
  foodDays: number;
  records: number;
}

const weeksOf = (h: History): Map<LocalDate, Week> => {
  const weeks = new Map<LocalDate, Week>();
  const on = (date: LocalDate): Week => {
    const monday = mondayOnOrBefore(date);
    const week = weeks.get(monday) ?? { workouts: [], trainedDays: new Set(), foodDays: 0, records: 0 };
    weeks.set(monday, week);
    return week;
  };
  for (const w of h.workouts) if (doneSetsOf(w) > 0) { on(w.date).workouts.push(w); on(w.date).trainedDays.add(w.date); }
  for (const d of h.food) if (d.entries.length > 0) on(d.date).foodDays += 1;
  for (const r of recordsBroken(h)) on(r.date).records += 1;
  return weeks;
};

/**
 * The challenge of the week of [monday]. It depends only on the weeks before, so it stays the same
 * all week, and past ones can be worked out again.
 */
const challengeOf = (weeks: ReadonlyMap<LocalDate, Week>, monday: LocalDate, library: MuscleLookup): Challenge => {
  const before = (n: number) => Array.from({ length: n }, (_, i) => weeks.get(addDays(monday, -7 * (i + 1))) ?? null);
  const now = weeks.get(monday);
  const month = before(4);
  const trained = month.reduce((n, w) => n + (w?.trainedDays.size ?? 0), 0);
  const kind = CHALLENGE_KINDS[Math.floor(Date.parse(`${monday}T00:00:00Z`) / WEEK_MS) % CHALLENGE_KINDS.length]!;

  if (kind === 'food' && month.some((w) => w && w.foodDays > 0)) return { kind, goal: FOOD_DAYS, done: now?.foodDays ?? 0 };
  if (kind === 'record' && trained > 0) return { kind, goal: 1, done: now?.records ?? 0 };
  if (kind === 'muscle') {
    // Only muscles the person does train: the one that got least lately.
    const known = setsPerMuscle(before(8).flatMap((w) => w?.workouts ?? []), library);
    const lately = setsPerMuscle(month.flatMap((w) => w?.workouts ?? []), library);
    const [muscle] = MUSCLES.filter((m) => known.has(m)).sort((a, b) => (lately.get(a) ?? 0) - (lately.get(b) ?? 0));
    if (muscle) return { kind, muscle, goal: MUSCLE_SETS, done: Math.floor(setsPerMuscle(now?.workouts ?? [], library).get(muscle) ?? 0) };
  }
  return { kind: 'days', goal: Math.min(Math.max(Math.ceil(trained / month.length), 2), MAX_TRAINED_DAYS), done: now?.trainedDays.size ?? 0 };
};

export const isMet = (c: Challenge): boolean => c.done >= c.goal;

export interface Game {
  readonly points: number;
  readonly level: Level;
  readonly medals: readonly Medal[];
  readonly challenge: Challenge;
}

export const gameOn = (history: History, today: LocalDate, library: MuscleLookup): Game => {
  const weeks = weeksOf(history);
  const thisWeek = mondayOnOrBefore(today);
  const medals = medalsOf(history);
  let points = medals.reduce((n, m) => n + MEDAL[rankOf(m.tier)]!, 0);
  // Weeks with nothing logged earn nothing, not even a challenge.
  for (const [monday, week] of weeks) {
    points += Math.min(week.trainedDays.size, MAX_TRAINED_DAYS) * TRAINED_DAY + week.records * RECORD + week.foodDays * FOOD_DAY;
    if (isMet(challengeOf(weeks, monday, library))) points += CHALLENGE;
  }
  return { points, level: levelOf(points), medals, challenge: challengeOf(weeks, thisWeek, library) };
};

/** The medals of [now] that are new, or better, than they were in [before]. */
export const newMedals = (before: ReadonlyMap<string, number>, now: readonly Medal[]): Medal[] =>
  now.filter((m) => rankOf(m.tier) > (before.get(m.id) ?? 0));

export const ranksOf = (medals: readonly Medal[]): Map<string, number> => new Map(medals.map((m) => [m.id, rankOf(m.tier)]));

/** A finished week, looked back on. */
export interface Recap {
  readonly monday: LocalDate;
  readonly isEmpty: boolean;
  readonly trainedDays: number;
  readonly minutes: number;
  readonly kg: number;
  readonly topMuscle: Muscle | null;
  readonly records: readonly ProgressEntry[];
  readonly food: ReturnType<typeof averageDay>;
  readonly points: number;
  readonly level: Level;
  readonly levelUp: boolean;
  readonly medals: readonly Medal[];
  readonly challenge: Challenge;
}

export const recapOf = (history: History, monday: LocalDate, library: MuscleLookup): Recap => {
  const sunday = addDays(monday, 6);
  const end = until(history, sunday);
  const after = gameOn(end, sunday, library);
  const before = gameOn(until(history, addDays(monday, -1)), addDays(monday, -1), library);
  const workouts = end.workouts.filter((w) => w.date >= monday && doneSetsOf(w) > 0);
  const food = averageDay(end.food.filter((d) => d.date >= monday));
  const records = recordsBroken(end).filter((r) => r.date >= monday);
  const [topMuscle] = [...setsPerMuscle(workouts, library)].sort((a, b) => b[1] - a[1]);
  return {
    monday,
    isEmpty: workouts.length === 0 && food === null && records.length === 0,
    trainedDays: new Set(workouts.map((w) => w.date)).size,
    minutes: Math.floor(workouts.reduce((ms, w) => ms + stopwatchOf(w).elapsedMs, 0) / 60_000),
    kg: workouts.reduce((kg, w) => kg + volumeOf(w), 0),
    topMuscle: topMuscle?.[0] ?? null,
    // Several in one week can be of the same exercise: only its last, best one is told.
    records: [...new Map(records.map((r) => [`${r.metric} ${r.exerciseKey}`, r])).values()],
    food,
    points: after.points - before.points,
    level: after.level,
    levelUp: after.level.number > before.level.number,
    medals: newMedals(ranksOf(before.medals), after.medals),
    challenge: after.challenge,
  };
};
