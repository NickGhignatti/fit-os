import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import it from './it.json';

export const LANGUAGES = { en: 'English', it: 'Italiano' } as const;
export type Language = keyof typeof LANGUAGES;

const STORAGE_KEY = 'language';

const isLanguage = (value: string | null): value is Language => value !== null && value in LANGUAGES;

/** The language picked in Settings, else the device's when the app speaks it, else English. */
const initialLanguage = (): Language => {
  if (typeof document === 'undefined') return 'en'; // not in a browser: a build script or a test
  try {
    const chosen = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(chosen)) return chosen;
  } catch {
    // storage blocked: go by the device
  }
  const device = navigator.language.slice(0, 2);
  return isLanguage(device) ? device : 'en';
};

const markPage = (language: string) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
};

i18next.on('languageChanged', markPage);
void i18next.use(initReactI18next).init({
  resources: { en: { translation: en }, it: { translation: it } },
  lng: initialLanguage(),
  fallbackLng: 'en',
  initAsync: false,
  interpolation: { escapeValue: false }, // React escapes
});

/**
 * The text for a key, in the language in use. Call it while rendering, never while a module
 * loads: [App] draws every screen again when the language changes, but constants stay as they were.
 */
export const t = i18next.t;

export const language = (): Language => i18next.language as Language;

/** Switches the language and remembers it on this device. */
export const setLanguage = (next: Language): void => {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // storage blocked: it lasts until the app is closed
  }
  void i18next.changeLanguage(next);
};
