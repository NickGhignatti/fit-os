import type { PlanKind } from '../community/ports';
import { copyDietPlan, copyTrainingPlan } from '../domain/copy';
import type { DietPlan } from '../domain/diet';
import type { TrainingPlan } from '../domain/trainingPlan';
import { fromBase64, pipe, toBase64 } from './crypto';

/** Telegram cuts a message at 4096 characters, the shortest limit among the usual chats. */
const MAX_LENGTH = 4000;

/** A plan as read from a link, not yet checked: anyone can write a link. */
export interface LinkedPlan {
  readonly kind: PlanKind;
  readonly payload: unknown;
}

/**
 * A link that holds [plan] itself, or null when it would be too long for a chat. The plan sits
 * after the #, a part browsers never send, so no server sees it.
 */
export const planLink = async (origin: string, kind: PlanKind, plan: TrainingPlan | DietPlan): Promise<string | null> => {
  let last = 0;
  const makeId = () => String(++last); // random ids do not compress, and whoever copies the plan gets new ones
  const payload = kind === 'training' ? copyTrainingPlan(plan as TrainingPlan, makeId) : copyDietPlan(plan as DietPlan, makeId);
  const packed = await pipe(new TextEncoder().encode(JSON.stringify({ kind, payload })), new CompressionStream('gzip'));
  const link = `${origin}/shared#${toBase64(packed).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
  return link.length > MAX_LENGTH ? null : link;
};

/** The plan in [hash], the part of a link from the #; null if it is damaged or no plan at all. */
export const readPlanLink = async (hash: string): Promise<LinkedPlan | null> => {
  if (hash.length > MAX_LENGTH) return null; // also bounds what a hostile link can unpack to
  try {
    const packed = fromBase64(hash.slice(1).replaceAll('-', '+').replaceAll('_', '/'));
    const { kind, payload } = JSON.parse(new TextDecoder().decode(await pipe(packed, new DecompressionStream('gzip')))) as LinkedPlan;
    return kind === 'training' || kind === 'diet' ? { kind, payload } : null;
  } catch {
    return null;
  }
};
