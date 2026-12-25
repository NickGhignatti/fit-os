import type { Equipment, ExerciseCategory, ExerciseLevel, Muscle } from '../domain/catalog';
import type { Nutrients } from '../domain/nutrition';
import { addDays, weekdayOf, type LocalDate, type PlanDay } from '../domain/plan';
import type { Profile } from '../domain/profile';
import { oneRepMax, type ProgressEntry, type Metric } from '../domain/progress';
import { SET_KINDS, isWorkingSet, kindOf, type Progression, type SetKind } from '../domain/workout';
import { language, t } from '../i18n';

/** Today in the device's timezone, "2026-10-17". */
export const today = (now: Date = new Date()): LocalDate => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

/** A number to read, with the language's decimal mark: "62.5", "62,5". */
const trim = (n: number, digits = 1): string =>
  Number(n.toFixed(digits)).toLocaleString(language(), { useGrouping: false, maximumFractionDigits: digits });

export const formatKcal = (n: number): string => `${Math.round(n)} kcal`;
export const formatGrams = (n: number): string => `${trim(n)} g`;
export const formatKg = (n: number): string => `${trim(n, 2)} kg`;
/** Millilitres as litres, without the unit: "1.75". */
export const formatLitres = (ml: number): string => trim(ml / 1000, 2);
/** Kilograms added up over many sets: "12,450 kg". */
export const formatVolume = (n: number): string => `${Math.round(n).toLocaleString(language())} kg`;
/** A weight without its unit, for when "kg" sits beside it: "62.5". */
export const formatWeight = (n: number): string => trim(n, 2);
export const formatMacros = (n: Nutrients): string =>
  t('format.macros', { protein: Math.round(n.protein), carbs: Math.round(n.carbs), fat: Math.round(n.fat) });

/** A length of time held: "45 s", or "1m 30s" from a minute up. */
export const formatSeconds = (seconds: number): string => (seconds < 60 ? `${seconds} s` : formatRest(seconds));

/**
 * The work of one set, without its load: "10" reps, "45 s" for a hold (1 rep of 45 s),
 * "5 × 5 s" for timed reps. Sets saved before timed sets existed read as untimed.
 */
export const setWork = (s: { readonly reps: number; readonly seconds?: number | null }): string => {
  const seconds = s.seconds ?? null;
  if (seconds === null) return String(s.reps);
  return s.reps === 1 ? formatSeconds(seconds) : `${s.reps} × ${formatSeconds(seconds)}`;
};

export const kindLabel = (kind: SetKind): string => t(`format.${kind}`);

/**
 * "3 × 10", "3 × 10 × 60 kg", "3 × 45 s", "4 × (5 × 5 s)", or a list when the sets differ. Warm-ups
 * and drops are only counted: "3 × 10 × 60 kg + 2 warm-up".
 */
export const setSummary = (all: readonly { reps: number; weight: number | null; seconds?: number | null; kind?: SetKind | null }[]): string => {
  const extras = SET_KINDS.map((kind) => ({ kind, n: all.filter((s) => kindOf(s) === kind).length })).filter((e) => e.n > 0)
    .map((e) => ` + ${t(e.kind === 'warmup' ? 'format.extraWarmup' : 'format.extraDrop', { n: e.n })}`).join('');
  return workSummary(all.filter(isWorkingSet)) + extras;
};

/** The working sets as two short texts, "3" and "10": how many, and the work of each ("8–12" when they differ). */
export const setsAndWork = (all: readonly { reps: number; weight: number | null; seconds?: number | null; kind?: SetKind | null }[]): { count: number; work: string } => {
  const working = all.filter(isWorkingSet);
  const sets = [...(working.length > 0 ? working : all)].sort((a, b) => a.reps * (a.seconds ?? 1) - b.reps * (b.seconds ?? 1));
  const [least, most] = [sets[0], sets.at(-1)].map((s) => (s ? setWork(s) : '–'));
  return { count: sets.length, work: least === most ? least! : `${least}–${most}` };
};

const workSummary = (sets: readonly { reps: number; weight: number | null; seconds?: number | null }[]): string => {
  const [first] = sets;
  if (!first) return t('format.noSets');
  const same = sets.every((s) => s.reps === first.reps && s.weight === first.weight && (s.seconds ?? null) === (first.seconds ?? null));
  const weight = (w: number | null) => (w === null ? '' : ` × ${trim(w, 2)} kg`);
  // Timed reps already hold a "×", so a count of them is bracketed to read unambiguously.
  const counted = (s: typeof first) => ((s.seconds ?? null) !== null && s.reps > 1 ? `(${setWork(s)})` : setWork(s));
  return same
    ? `${sets.length} × ${counted(first)}${weight(first.weight)}`
    : sets.map((s) => `${setWork(s)}${weight(s.weight)}`).join(' · ');
};

/** A rest time: "Off", "45s", "2m", "1m 30s". */
export const formatRest = (seconds: number): string => {
  if (seconds <= 0) return t('common.off');
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m === 0 ? `${s}s` : s === 0 ? `${m}m` : `${m}m ${s}s`;
};

/** "+2.5 kg when every set is done", "up to 12 reps, then +2.5 kg". */
export const describeProgression = (p: Progression): string =>
  p.topReps === null ? t('format.progression', { step: formatKg(p.stepKg) }) : t('format.progressionTop', { reps: p.topReps, step: formatKg(p.stepKg) });

/** A countdown on a clock face: "1:05". */
export const clockTime = (ms: number): string => {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** Time gone by on a stopwatch: "4:07", or "1:02:09" past the hour. */
export const elapsedTime = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
};

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The day as it is written inside a sentence: "Monday", "lunedì". 5 January 2026 is a Monday. */
export const dayInText = (day: Exclude<PlanDay, 0>): string =>
  new Date(2026, 0, 4 + day).toLocaleDateString(language(), { weekday: 'long' });
export const dayName = (day: PlanDay): string => (day === 0 ? t('format.everyDay') : capitalized(dayInText(day)));
export const shortDayName = (day: PlanDay): string => (day === 0 ? t('format.daily') : dayName(day).slice(0, 3));

/** "Saturday 17 October". */
export const dateTitle = (date: LocalDate): string => {
  const d = new Date(`${date}T12:00:00`);
  return `${dayName(weekdayOf(date))} ${d.getDate()} ${d.toLocaleString(language(), { month: 'long' })}`;
};

export const relativeDay = (date: LocalDate, now: LocalDate = today()): string =>
  date === now ? t('format.today') : date === addDays(now, -1) ? t('format.yesterday') : date === addDays(now, 1) ? t('format.tomorrow') : dateTitle(date);

export const muscleLabel = (muscle: Muscle): string => t(`muscle.${muscle}`);
export const equipmentLabel = (equipment: Equipment): string => t(`equipment.${equipment}`);
export const levelLabel = (level: ExerciseLevel): string => t(`level.${level}`);
export const categoryLabel = (category: ExerciseCategory): string => t(`category.${category}`);
export const metricLabel = (metric: Metric): string => t(`metric.${metric}`);

/**
 * The meals a day is split into when no diet plans it. Stored in this form whatever the language,
 * so a change of language never splits a day in two; [mealLabel] is what people read.
 */
export const DEFAULT_MEALS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'] as const;

/** A stored meal name as people read it: the usual four translated, any other as it was typed. */
export const mealLabel = (name: string): string => {
  switch (name) {
    case 'Breakfast': return t('meal.breakfast');
    case 'Lunch': return t('meal.lunch');
    case 'Snack': return t('meal.snack');
    case 'Dinner': return t('meal.dinner');
    default: return name;
  }
};

/** The name to store for a meal typed or picked as [label]: the reverse of [mealLabel]. */
export const mealFromLabel = (label: string): string => DEFAULT_MEALS.find((name) => mealLabel(name) === label.trim()) ?? label;

/** The meals of a day the user chose, or the usual four. Diet plans with meals that day win over it. */
export const mealNamesOf = (profile: Profile): readonly string[] => profile.mealNames ?? DEFAULT_MEALS;

/** Parses a decimal typed with a comma or a dot; null when it is not a number. */
export const parseNumber = (text: string): number | null => {
  const n = Number.parseFloat(text.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** 1325 seconds -> "22:05"; 3725 -> "1:02:05". */
export const formatDuration = (seconds: number): string => {
  const total = Math.round(seconds);
  const [h, m, sec] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};

/** "22:05", "1:02:05" or plain seconds ("90") -> seconds; null when it is not a time. */
export const parseDuration = (text: string): number | null => {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((n) => n >= 60)) return null;
  const seconds = numbers.reduce((total, n) => total * 60 + n, 0);
  return seconds > 0 ? seconds : null;
};

/** Metres -> "800 m" or "5.2 km". */
export const formatDistance = (metres: number): string =>
  metres >= 1000 ? `${trim(metres / 1000, 2)} km` : `${trim(metres, 0)} m`;

/** "100 kg × 5", "25 reps", "62 cm", "1m 30s" held, "21:45", "5.2 km". */
export const describeEntry = (e: ProgressEntry): string => {
  switch (e.metric) {
    case 'weight': return e.reps && e.reps > 1 ? `${formatKg(e.value)} × ${e.reps}` : formatKg(e.value);
    case 'reps': return t('format.reps', { count: e.value });
    case 'length': return `${trim(e.value)} cm`;
    case 'hold': return formatSeconds(e.value);
    case 'time': return formatDuration(e.value);
    case 'distance': return formatDistance(e.value);
  }
};

/** For lifts of several reps, the one-rep max they imply; otherwise null. */
export const impliedOneRepMax = (r: ProgressEntry): string | null =>
  r.metric === 'weight' && r.reps && r.reps > 1 ? `≈ ${formatKg(oneRepMax(r.value, r.reps))} 1RM` : null;
