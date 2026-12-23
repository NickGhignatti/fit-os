/** One released change, as the app shows it in "What's new". */
export interface ChangelogEntry {
  /** The commit's hash: tells entries apart, and which the person has already seen. */
  readonly id: string;
  /** When it was committed, ISO 8601. */
  readonly date: string;
  /** The commit's first line; the app shows it as [headlineOf]. */
  readonly title: string;
  /** The commit's description, written for the people who use the app (see CLAUDE.md). */
  readonly body: string;
}

/** Whether there is something the person has not read: the newest entry (the first) is not the one last seen. */
export const hasUnseen = (entries: readonly ChangelogEntry[], seenId: string | null): boolean => {
  const [newest] = entries;
  return newest !== undefined && newest.id !== seenId;
};

/** The kind of change that starts a commit's first line, such as "feat(web): ". */
const KIND = /^([a-z]+)(?:\([\w-]+\))?!?:\s+/;

/** The commit's first line as people read it: without its kind, and starting with a capital. */
export const headlineOf = ({ title }: ChangelogEntry): string => {
  const text = title.replace(KIND, '');
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** What a change is about, by the words of its first line; the first match wins. */
const TOPICS: readonly (readonly [words: RegExp, emoji: string])[] = [
  [/^fix\b/, '🛠️'],
  [/^docs\b/, '📄'],
  [/photo|dishes|recogniser/i, '📸'],
  [/barcode/i, '🔎'],
  [/water/i, '💧'],
  [/target|macro|calorie/i, '🎯'],
  [/chart|stats|progress|record/i, '📈'],
  [/meal|diet|food/i, '🥗'],
  [/muscle|body/i, '💪'],
  [/workout|exercise|training|session|sets/i, '🏋️'],
];

export const emojiOf = ({ title }: ChangelogEntry): string => TOPICS.find(([words]) => words.test(title))?.[1] ?? '✨';
