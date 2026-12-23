import type { CustomExercise } from '../domain/catalog';

/** Sends exercises people made up, to be checked by hand and added to everyone's catalogue. */
export interface ExerciseContributions {
  /** Sends the name, muscles and equipment. Notes stay on the device: they can hold anything personal. */
  send(exercise: CustomExercise): Promise<void>;
}

/** Calls share_exercise() of supabase/migrations/20261223000000_exercise_contributions.sql. */
export class SupabaseExerciseContributions implements ExerciseContributions {
  constructor(
    private readonly url: string,
    private readonly key: string,
    private readonly fetchImpl: typeof fetch = (...args) => fetch(...args),
  ) {}

  async send(exercise: CustomExercise): Promise<void> {
    // publishable keys go in `apikey` alone; the older anon key is a JWT and is also the bearer
    const headers: Record<string, string> = { apikey: this.key, 'content-type': 'application/json' };
    if (this.key.startsWith('eyJ')) headers.authorization = `Bearer ${this.key}`;
    const response = await this.fetchImpl(`${this.url}/rest/v1/rpc/share_exercise`, {
      method: 'POST', headers, body: JSON.stringify({
        p_name: exercise.name, p_muscle: exercise.muscle, p_secondary_muscles: exercise.secondaryMuscles ?? [], p_equipment: exercise.equipment,
      }),
    });
    if (!response.ok) throw new Error(`exercise contribution failed: ${response.status} ${await response.text()}`);
  }
}
