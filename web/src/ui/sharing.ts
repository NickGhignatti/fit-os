/** Whether this device's person agreed to share meal photos: asked once, changed in Profile. Null until asked. */
export type PhotoSharing = 'yes' | 'no' | null;

const SHARING_KEY = 'fit-os.share-meal-photos';

// Browser storage can be missing or refuse (private windows): then the question is simply asked again.
export const readPhotoSharing = (): PhotoSharing => {
  try {
    const choice = localStorage.getItem(SHARING_KEY);
    return choice === 'yes' || choice === 'no' ? choice : null;
  } catch {
    return null;
  }
};

export const writePhotoSharing = (choice: 'yes' | 'no') => {
  try {
    localStorage.setItem(SHARING_KEY, choice);
  } catch {
    // not remembered: asked again next time
  }
};
