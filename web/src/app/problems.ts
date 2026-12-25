/** Where problems are reported: public, so the person reads the text before sending it. */
const NEW_ISSUE = 'https://github.com/NickGhignatti/fit-os/issues/new';

/** The report travels inside a link, and GitHub refuses links over about 8000 characters. */
const MAX_ERROR = 1000;
export const MAX_DESCRIPTION = 600;

let last: string | null = null;

/** Remembers the latest error, on this device and only while the app is open, for a report the person may write. */
export const noteProblem = (error: unknown): void => {
  const name = String(error);
  const stack = error instanceof Error ? error.stack ?? '' : '';
  // Safari and Firefox leave the message out of the stack.
  last = `${window.location.pathname}\n${stack.startsWith(name) ? stack : `${name}\n${stack}`}`.trim().slice(0, MAX_ERROR);
};

export const watchForProblems = (): void => {
  window.addEventListener('error', (e) => noteProblem(e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => noteProblem(e.reason));
};

/** What goes with a report besides the person's own words. */
export const problemDetails = (version: string): string =>
  [`Version: ${version}`, `Browser: ${navigator.userAgent}`, ...(last ? [`Last error: ${last}`] : [])].join('\n');

export const reportText = (description: string, details: string): string => `${description.trim()}\n\n\`\`\`\n${details}\n\`\`\``.trim();

/** A new GitHub issue with everything filled in, for the person to read and send. */
export const reportLink = (description: string, details: string): string =>
  `${NEW_ISSUE}?${new URLSearchParams({ title: description.trim().split('\n')[0]!.slice(0, 80), body: reportText(description, details) })}`;
