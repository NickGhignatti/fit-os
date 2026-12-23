import type { ProductRepository } from '../domain/catalog';
import { ExerciseLibrary, SqlSavedProducts, OpenFoodFactsRepository, ProductSources, StaticBasicFoods, UsdaBrandedRepository, StaticExerciseCatalog } from '../data/catalog';
import {
  SqlCustomExercises,
  SqlCustomFoodRepository,
  SqlFavoriteFoodRepository,
  SqlFoodLogRepository,
  SqlProgress,
  SqlProfileRepository,
  SqlTransactionRunner,
  SqlWorkoutRepository,
  sqlDietPlans,
  sqlTrainingPlans,
} from '../data/repositories';
import { OnnxFoodRecognizer, type FoodRecognizer } from '../data/foodRecognizer';
import { SupabaseExerciseContributions, type ExerciseContributions } from '../data/exerciseContributions';
import { SupabasePhotoContributions, type PhotoContributions } from '../data/photoContributions';
import { CacheSharedFileInbox, type SharedFileInbox } from '../data/importFile';
import type { Store } from '../data/store';
import type { Community } from '../community/ports';
import { createCommunity } from '../community/supabase';
import { Sync } from '../sync/sync';
import { SupabaseTransferGateway, type TransferGateway } from '../transfer/gateway';
import type { AppConfig } from './config';

/** Everything the screens depend on, built once at start-up. Screens get it through context. */
export interface Container {
  readonly store: Store;
  readonly repos: {
    readonly workouts: SqlWorkoutRepository;
    readonly trainingPlans: ReturnType<typeof sqlTrainingPlans>;
    readonly dietPlans: ReturnType<typeof sqlDietPlans>;
    readonly foodLog: SqlFoodLogRepository;
    readonly customFoods: SqlCustomFoodRepository;
    readonly favorites: SqlFavoriteFoodRepository;
    readonly profile: SqlProfileRepository;
    readonly progress: SqlProgress;
    readonly transaction: SqlTransactionRunner;
    readonly exercises: ExerciseLibrary;
    readonly customExercises: SqlCustomExercises;
    readonly basicFoods: StaticBasicFoods;
    readonly products: ProductRepository;
    readonly savedProducts: SqlSavedProducts;
  };
  /** Null when no Supabase is configured: sending and receiving are then unavailable. */
  readonly transfer: TransferGateway | null;
  /** Accounts, the public plan library and the server side of Sync. Null when no Supabase is configured. */
  readonly community: Community | null;
  /** Keeps the devices of an account equal. Null when there are no accounts. */
  readonly sync: Sync | null;
  readonly foodRecognizer: FoodRecognizer;
  /** Where shared meal photos go. Null when no Supabase is configured: the app then never asks. */
  readonly photoContributions: PhotoContributions | null;
  /** Null when there is no server to send shared exercises to. */
  readonly exerciseContributions: ExerciseContributions | null;
  /** Files shared to the installed app from another app. */
  readonly sharedFiles: SharedFileInbox;
}

export const createContainer = (config: AppConfig, store: Store): Container => {
  const customExercises = new SqlCustomExercises(store);
  const community = config.transferEnabled ? createCommunity(config.supabaseUrl, config.supabaseKey) : null;
  return {
  store,
  repos: {
    workouts: new SqlWorkoutRepository(store),
    trainingPlans: sqlTrainingPlans(store),
    dietPlans: sqlDietPlans(store),
    foodLog: new SqlFoodLogRepository(store),
    customFoods: new SqlCustomFoodRepository(store),
    favorites: new SqlFavoriteFoodRepository(store),
    profile: new SqlProfileRepository(store),
    progress: new SqlProgress(store),
    transaction: new SqlTransactionRunner(store),
    exercises: new ExerciseLibrary(new StaticExerciseCatalog(), customExercises),
    customExercises,
    basicFoods: new StaticBasicFoods(),
    products: new ProductSources([new OpenFoodFactsRepository(), new UsdaBrandedRepository(config.usdaApiKey || undefined)]),
    savedProducts: new SqlSavedProducts(store),
  },
  transfer: config.transferEnabled ? new SupabaseTransferGateway(config.supabaseUrl, config.supabaseKey) : null,
  community,
  sync: community && new Sync(store, community.blocks, community.auth),
  foodRecognizer: new OnnxFoodRecognizer(),
  photoContributions: config.transferEnabled ? new SupabasePhotoContributions(config.supabaseUrl, config.supabaseKey) : null,
  exerciseContributions: config.transferEnabled ? new SupabaseExerciseContributions(config.supabaseUrl, config.supabaseKey) : null,
  sharedFiles: new CacheSharedFileInbox(),
};
};
