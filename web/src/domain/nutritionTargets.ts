import type { Nutrients } from './nutrition';
import type { Profile } from './profile';

const PROTEIN_G_PER_KG = 1.8;
const FAT_SHARE = 0.25;
const PROTEIN_SHARE_WITHOUT_WEIGHT = 0.25;
const KCAL_PER_G_PROTEIN = 4;
const KCAL_PER_G_CARBS = 4;
const KCAL_PER_G_FAT = 9;

/** The usual split of [kcal]: protein by body weight, fat as a share of calories, carbs for the rest. */
const split = (kcal: number, weightKg: number | null): Nutrients => {
  const proteinKcal = weightKg !== null ? weightKg * PROTEIN_G_PER_KG * KCAL_PER_G_PROTEIN : kcal * PROTEIN_SHARE_WITHOUT_WEIGHT;
  const fatKcal = kcal * FAT_SHARE;
  const carbsKcal = Math.max(0, kcal - proteinKcal - fatKcal);
  return {
    kcal,
    protein: proteinKcal / KCAL_PER_G_PROTEIN,
    carbs: carbsKcal / KCAL_PER_G_CARBS,
    fat: fatKcal / KCAL_PER_G_FAT,
  };
};

/** Energy of the macros the user set, when they set all three. */
const kcalOfMacros = (protein: number, carbs: number, fat: number): number =>
  protein * KCAL_PER_G_PROTEIN + carbs * KCAL_PER_G_CARBS + fat * KCAL_PER_G_FAT;

/**
 * The day's targets, from the numbers the user set:
 *  - calories: theirs, else what their three macros add up to;
 *  - protein and fat: theirs, else the usual share;
 *  - carbs: theirs, else whatever calories are left after protein and fat.
 * Null until there are calories to start from.
 */
export const targetsForProfile = (profile: Profile, weightKg: number | null): Nutrients | null => {
  const { customKcal, customProtein, customCarbs, customFat } = profile;
  const allMacros = customProtein !== null && customCarbs !== null && customFat !== null;
  const kcal = customKcal ?? (allMacros ? kcalOfMacros(customProtein, customCarbs, customFat) : null);
  if (kcal === null) return null;

  const base = split(kcal, weightKg);
  const protein = customProtein ?? base.protein;
  const fat = customFat ?? base.fat;
  const carbs = customCarbs ?? Math.max(0, (kcal - protein * KCAL_PER_G_PROTEIN - fat * KCAL_PER_G_FAT) / KCAL_PER_G_CARBS);
  return { kcal, protein, carbs, fat };
};
