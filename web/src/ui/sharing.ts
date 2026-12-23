/** What a person can agree to share, each on its own: a yes to one is never a yes to the other. */
export type Shared = 'meal-photos' | 'exercises';

/** The answer on this device, changed in Settings. Null until asked. */
export type Sharing = 'yes' | 'no' | null;

const keyOf = (what: Shared): string => `fit-os.share-${what}`;

// Browser storage can be missing or refuse (private windows): then nothing counts as agreed.
export const readSharing = (what: Shared): Sharing => {
  try {
    const choice = localStorage.getItem(keyOf(what));
    return choice === 'yes' || choice === 'no' ? choice : null;
  } catch {
    return null;
  }
};

export const writeSharing = (what: Shared, choice: 'yes' | 'no') => {
  try {
    localStorage.setItem(keyOf(what), choice);
  } catch {
    // not remembered: asked again next time
  }
};
