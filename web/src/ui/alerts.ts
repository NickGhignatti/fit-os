import { useEffect } from 'react';

let audio: AudioContext | undefined;

/** Browsers, iPhones above all, only let a page play sound once a tap has started it. */
const unlockSound = () => {
  if (typeof AudioContext === 'undefined') return;
  audio ??= new AudioContext();
  if (audio.state !== 'running') void audio.resume().catch(() => undefined);
};

/** Two short beeps, if a tap has let the page play sound. */
export const beep = (): void => {
  if (audio?.state !== 'running') return;
  for (const after of [0, 0.25]) {
    const start = audio.currentTime + after;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.4, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.18); // a sudden stop would click
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.18);
  }
};

/** Lets [beep] be heard: any tap made while the screen using this is open unlocks it. */
export const useSound = (): void => useEffect(() => {
  document.addEventListener('click', unlockSound, true);
  document.addEventListener('touchend', unlockSound, true);
  return () => {
    document.removeEventListener('click', unlockSound, true);
    document.removeEventListener('touchend', unlockSound, true);
  };
}, []);

/** Keeps the screen from turning off while [active]. Browsers that cannot, or refuse to on low battery, just let it. */
export const useScreenOn = (active: boolean): void => useEffect(() => {
  if (!active || !navigator.wakeLock) return;
  let lock: WakeLockSentinel | undefined;
  let over = false;
  // The browser lets go each time the app is left, so ask again on the way back.
  const hold = () => {
    if (document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then((held) => {
      if (over) void held.release();
      else lock = held;
    }, () => undefined);
  };
  hold();
  document.addEventListener('visibilitychange', hold);
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', hold);
    void lock?.release();
  };
}, [active]);
