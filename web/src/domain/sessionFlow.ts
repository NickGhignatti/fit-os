import { isExerciseDone, isWorkingSet, kindOf, restAfterOf, restOf, type Exercise, type Workout } from './workout';

/** What comes right after a set. */
export type AfterSet =
  /** Go on without rest: a drop set, or the other exercise of a superset. */
  | { readonly kind: 'go_on'; readonly next: Exercise }
  | { readonly kind: 'rest'; readonly seconds: number }
  /** The exercise, or the whole superset, is over; [next] is what is left to do, if anything. */
  | { readonly kind: 'finished'; readonly next: Exercise | null; readonly seconds: number };

/** The exercises done in turns with the one at [index], itself included. */
export const supersetOf = (exercises: readonly Exercise[], index: number): readonly Exercise[] => {
  let first = index;
  while (first > 0 && exercises[first - 1]!.supersetWithNext) first -= 1;
  let last = index;
  while (last < exercises.length - 1 && exercises[last]!.supersetWithNext) last += 1;
  return exercises.slice(first, last + 1);
};

const roundsDone = (e: Exercise): number => e.sets.filter((s) => s.done && isWorkingSet(s)).length;

/** What to do now that set [setId] is done; [workout] already has it ticked. */
export const afterSet = (workout: Workout, setId: string): AfterSet | null => {
  const index = workout.exercises.findIndex((e) => e.sets.some((s) => s.id === setId));
  const exercise = workout.exercises[index];
  if (!exercise) return null;
  const at = exercise.sets.findIndex((s) => s.id === setId);
  const following = exercise.sets[at + 1];
  if (following && !following.done && kindOf(following) === 'drop') return { kind: 'go_on', next: exercise };

  const group = supersetOf(workout.exercises, index);
  const isWarmup = kindOf(exercise.sets[at]!) === 'warmup';
  const partner = isWarmup ? undefined
    : group.find((e) => e.id !== exercise.id && !isExerciseDone(e) && e.sets.length > 0 && roundsDone(e) < roundsDone(exercise));
  if (partner) return { kind: 'go_on', next: partner };
  if (group.some((e) => e.sets.some((s) => !s.done))) return { kind: 'rest', seconds: restOf(exercise) };
  return {
    kind: 'finished',
    next: workout.exercises.find((e) => !isExerciseDone(e)) ?? null,
    seconds: restAfterOf(group.at(-1)!),
  };
};
