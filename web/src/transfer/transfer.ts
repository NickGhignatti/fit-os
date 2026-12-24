/** What can be shared as a file. */
export type TransferKind = 'training_plan' | 'diet_plan' | 'workout' | 'food_log_day';

export const TRANSFER_KINDS: readonly TransferKind[] = ['training_plan', 'diet_plan', 'workout', 'food_log_day'];
const VERSION = 1;

/** What a shared file holds. [data] is the item's JSON; the importer validates it. */
export interface Envelope {
  readonly v: typeof VERSION;
  readonly kind: TransferKind;
  readonly data: unknown;
  readonly sentAt: string;
}

/**
 * An item as a file anyone can keep or pass on (".fitos.txt"), not encrypted.
 */
export const envelopeFile = (kind: TransferKind, data: unknown, now: () => Date = () => new Date()): string =>
  JSON.stringify({ v: VERSION, kind, data, sentAt: now().toISOString() } satisfies Envelope, null, 2);

export const parseEnvelope = (text: string): Envelope | null => {
  try {
    const value = JSON.parse(text) as Partial<Envelope>;
    return value.v === VERSION && TRANSFER_KINDS.includes(value.kind as TransferKind) && typeof value.sentAt === 'string'
      ? (value as Envelope)
      : null;
  } catch {
    return null;
  }
};
