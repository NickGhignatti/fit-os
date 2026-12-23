import type { LocalDate } from './plan';

/** What the user set for themselves. Everything is optional. */
export interface Profile {
  /** The calories to eat in a day; without them, what the three macros add up to. */
  readonly customKcal: number | null;
  /** The grams of each macro; one left out is worked out from the calories. */
  readonly customProtein: number | null;
  readonly customCarbs: number | null;
  readonly customFat: number | null;
  /** The meals of a day, in order, when no diet plan sets them; null for the usual four. */
  readonly mealNames: readonly string[] | null;
  /** The widgets chosen for each board; a board left out shows its defaults. */
  readonly layout?: Layouts;
}

/** A widget takes half the width or all of it. */
export type WidgetSize = 'half' | 'full';

/** One widget on a board, by the id of its kind. Boards fill from the top, in this order. */
export interface WidgetSlot {
  readonly id: string;
  readonly size: WidgetSize;
}

/** The boards whose widgets can be chosen. */
export interface Layouts {
  readonly today?: readonly WidgetSlot[];
}

/** How many meals a day the user may choose between. */
export const MAX_MEALS = 8;

export const defaultProfile: Profile = {
  customKcal: null,
  customProtein: null,
  customCarbs: null,
  customFat: null,
  mealNames: null,
};

/** One weigh-in; there is at most one per day. */
/** What a body-composition scale reports besides weight. */
export type BodyMeasure = 'fatPct' | 'leanKg' | 'muscleKg' | 'proteinPct' | 'waterPct' | 'boneKg' | 'visceralFat';

export interface BodyMeasureInfo {
  readonly key: BodyMeasure;
  readonly label: string;
  /** Shown beside the value; empty for a plain rating. */
  readonly unit: '%' | 'kg' | '';
  readonly min: number;
  readonly max: number;
}

/** Every measure that can go with a weigh-in, in the order a scale usually lists them. */
export const BODY_MEASURES: readonly BodyMeasureInfo[] = [
  { key: 'fatPct', label: 'Body fat', unit: '%', min: 1, max: 75 },
  { key: 'leanKg', label: 'Lean mass', unit: 'kg', min: 10, max: 300 },
  { key: 'muscleKg', label: 'Muscle mass', unit: 'kg', min: 5, max: 250 },
  { key: 'proteinPct', label: 'Protein', unit: '%', min: 1, max: 50 },
  { key: 'waterPct', label: 'Body water', unit: '%', min: 10, max: 90 },
  { key: 'boneKg', label: 'Bone mass', unit: 'kg', min: 0.5, max: 15 },
  { key: 'visceralFat', label: 'Visceral fat', unit: '', min: 1, max: 60 },
];

export type BodyComposition = { readonly [K in BodyMeasure]?: number };

export interface WeightEntry {
  readonly id: string;
  readonly date: LocalDate;
  readonly kg: number;
  /** The other numbers measured with it, if any. Weigh-ins from before these existed have none. */
  readonly body?: BodyComposition;
}

/** Kilograms gained (or lost, below zero) between the first and the last weigh-in from [since] on; null with fewer than two. [weights] go by date. */
export const weightChange = (weights: readonly WeightEntry[], since: LocalDate): number | null => {
  const recent = weights.filter((w) => w.date >= since);
  return recent.length < 2 ? null : recent.at(-1)!.kg - recent[0]!.kg;
};
