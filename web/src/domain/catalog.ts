import type { FoodItem } from './nutrition';
import type { Stream } from './repositories';
import { rank } from './textSearch';

// ---- Exercises --------------------------------------------------------------

export type ExerciseCategory =
  | 'strength' | 'stretching' | 'plyometrics' | 'powerlifting' | 'olympic_weightlifting' | 'strongman' | 'cardio';

export type ExerciseLevel = 'beginner' | 'intermediate' | 'expert';

export const EQUIPMENT = [
  'body_only', 'barbell', 'dumbbell', 'kettlebells', 'cable', 'machine', 'bands',
  'e_z_curl_bar', 'medicine_ball', 'exercise_ball', 'foam_roll', 'other',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];

export const MUSCLES = [
  'abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms', 'glutes', 'hamstrings',
  'lats', 'lower_back', 'middle_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps',
] as const;
export type Muscle = (typeof MUSCLES)[number];

/** An exercise from the bundled catalogue (free-exercise-db), with how to perform it. */
export interface ExerciseInfo {
  readonly id: string;
  readonly name: string;
  readonly category: ExerciseCategory;
  readonly level: ExerciseLevel;
  /** Null when the catalogue does not say. */
  readonly equipment: Equipment | null;
  readonly primaryMuscles: readonly Muscle[];
  readonly secondaryMuscles: readonly Muscle[];
  readonly instructions: readonly string[];
  /** Photos of the movement, usually its start and end position. */
  readonly imageUrls: readonly string[];
  /** True for an exercise the user made up; false or absent for the bundled catalogue. */
  readonly custom?: boolean;
}

/** Filters for browsing the catalogue; null means any. */
export interface ExerciseFilter {
  readonly muscle: Muscle | null;
  readonly equipment: Equipment | null;
}

export const noFilter: ExerciseFilter = { muscle: null, equipment: null };

export const matches = (filter: ExerciseFilter, e: ExerciseInfo): boolean =>
  (filter.muscle === null || e.primaryMuscles.includes(filter.muscle)) &&
  (filter.equipment === null || filter.equipment === e.equipment);

/** An exercise the user made up. It lives on this device only, next to the bundled catalogue. */
export interface CustomExercise {
  /** "custom:" followed by a unique id, so it can never clash with a catalogue id. */
  readonly id: string;
  readonly name: string;
  readonly muscle: Muscle | null;
  /** Muscles that help; absent on exercises saved before they could be chosen. */
  readonly secondaryMuscles?: readonly Muscle[];
  readonly equipment: Equipment | null;
  readonly notes: string;
}

const CUSTOM_PREFIX = 'custom:';

export const customExerciseId = (unique: string): string => `${CUSTOM_PREFIX}${unique}`;

export const isCustomId = (id: string | null | undefined): boolean => id != null && id.startsWith(CUSTOM_PREFIX);

/** A custom exercise as the rest of the app sees any exercise. */
export const customToInfo = (e: CustomExercise): ExerciseInfo => ({
  id: e.id,
  name: e.name,
  category: 'strength',
  level: 'beginner',
  equipment: e.equipment,
  primaryMuscles: e.muscle ? [e.muscle] : [],
  secondaryMuscles: e.secondaryMuscles ?? [],
  instructions: e.notes.trim() ? [e.notes.trim()] : [],
  imageUrls: [],
  custom: true,
});

export interface CustomExerciseRepository {
  /** Sorted by name. */
  observeAll(): Stream<CustomExercise[]>;
  getAll(): Promise<CustomExercise[]>;
  /** Creates the exercise, or replaces the stored one with the same id. */
  save(exercise: CustomExercise): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Finds the catalogue id of an exercise named [name]; null when no exercise has that name. */
export type ExerciseLinker = (name: string) => Promise<string | null>;

/** A name with only its letters and digits, lower case and without accents: "Pull-ups" and "pullups" meet. */
const compactName = (name: string): string =>
  name.normalize('NFD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * Links plans written elsewhere (by hand, by an AI) to the catalogue: an exercise whose name is a
 * catalogue name, give or take case, accents, spaces and punctuation, gets that exercise's id, so
 * it shows its photos and instructions. Your own exercises win over the bundled ones of the same
 * name. A fuzzier match is left out on purpose: linking the wrong exercise is worse than none.
 * The catalogue is read once per linker, on first use.
 */
export const catalogLinker = (exercises: ExerciseCatalogRepository): ExerciseLinker => {
  let byName: Promise<ReadonlyMap<string, string>> | null = null;
  const index = async () => {
    const map = new Map<string, string>();
    for (const e of await exercises.search('', noFilter)) { // yours first, then the bundled ones
      const key = compactName(e.name);
      if (!map.has(key)) map.set(key, e.id);
    }
    return map;
  };
  return async (name) => (await (byName ??= index())).get(compactName(name)) ?? null;
};

export interface ExerciseCatalogRepository {
  /** Exercises passing [filter] and matching [query] (all of them for a blank query), best first. */
  search(query: string, filter: ExerciseFilter): Promise<ExerciseInfo[]>;
  get(id: string): Promise<ExerciseInfo | undefined>;
}

// ---- Foods ------------------------------------------------------------------

/** Basic foods (CREA tables), available offline. */
export interface BasicFoodRepository {
  /** Foods matching [query], best first; empty for a blank query. */
  search(query: string): Promise<FoodItem[]>;
  /** The food with this CREA code, e.g. "000805". */
  byCode(code: string): Promise<FoodItem | undefined>;
}

export type ProductLookup =
  | { readonly status: 'found'; readonly product: FoodItem }
  /** Unknown barcode, or a product without nutrition data: then `known` holds its name and brand. */
  | { readonly status: 'not_found'; readonly known?: { readonly name: string; readonly brand: string | null } }
  /** No network, or the service did not answer. */
  | { readonly status: 'unavailable' };

export type ProductSearch =
  | { readonly status: 'results'; readonly products: readonly FoodItem[] }
  | { readonly status: 'unavailable' };

/** Packaged products from Open Food Facts; needs a network connection. */
export interface ProductRepository {
  findByBarcode(barcode: string): Promise<ProductLookup>;
  search(query: string): Promise<ProductSearch>;
}

/** Packaged products the user scanned or ate, kept so they can be found again offline. */
export interface SavedProductRepository {
  /** Saves the product, or refreshes the saved copy with newer data. */
  save(product: FoodItem): Promise<void>;
  find(barcode: string): Promise<FoodItem | undefined>;
  search(query: string): Promise<FoodItem[]>;
}

/** A food's name with its brand, as matched by searches ("yogurt conad" works). */
export const searchableName = (food: FoodItem): string => [food.name, food.brand].filter(Boolean).join(' ');

/** Searches the foods available offline: the user's own, products seen before, and the basic ones. */
export const searchFoods = async (
  repos: {
    basicFoods: BasicFoodRepository;
    customFoods: { search(query: string): Promise<FoodItem[]> };
    savedProducts: SavedProductRepository;
  },
  query: string,
): Promise<FoodItem[]> => {
  const [custom, saved, basic] = await Promise.all([
    repos.customFoods.search(query),
    repos.savedProducts.search(query),
    repos.basicFoods.search(query),
  ]);
  return rank(query, [...custom, ...saved, ...basic], searchableName);
};

/**
 * Looks a barcode up and saves what it finds. A food the user created for this barcode comes first,
 * without asking online. Offline, a product scanned or eaten before is still found from the saved copy.
 */
export const lookUpBarcode = async (
  repos: {
    products: ProductRepository;
    savedProducts: SavedProductRepository;
    customFoods: { findByBarcode(barcode: string): Promise<FoodItem | undefined> };
  },
  barcode: string,
): Promise<ProductLookup> => {
  const own = await repos.customFoods.findByBarcode(barcode);
  if (own) return { status: 'found', product: own };
  const lookup = await repos.products.findByBarcode(barcode);
  if (lookup.status === 'found') {
    await repos.savedProducts.save(lookup.product);
    return lookup;
  }
  if (lookup.status === 'unavailable') {
    const saved = await repos.savedProducts.find(barcode);
    if (saved) return { status: 'found', product: saved };
  }
  return lookup;
};
