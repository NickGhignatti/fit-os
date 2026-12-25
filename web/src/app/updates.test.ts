import { describe, expect, it } from 'vitest';
import { keepUpToDate, type UpdateEnvironment } from './updates';

const fakeEnvironment = (controlled: boolean) => {
  const log = { reloads: 0, checks: 0, takeOvers: 0, busy: false };
  const listeners: { return: ((awayMs: number) => void)[]; controller: (() => void)[]; timer: (() => void)[] } = { return: [], controller: [], timer: [] };
  const env: UpdateEnvironment = {
    onReturn: (l) => void listeners.return.push(l),
    busy: () => log.busy,
    controlled,
    onControllerChange: (l) => void listeners.controller.push(l),
    every: (_ms, l) => void listeners.timer.push(l),
    reload: () => void log.reloads++,
  };
  const check = () => void log.checks++;
  const takeOver = () => void log.takeOvers++;
  return { env, check, takeOver, log, listeners };
};

describe('keeping the app up to date', () => {
  it('looks for a new version at start, each time the app comes back, and on a timer', () => {
    const { env, check, takeOver, log, listeners } = fakeEnvironment(true);
    keepUpToDate(check, takeOver, env);
    expect(log.checks).toBe(1);
    listeners.return.forEach((l) => l(0));
    listeners.timer.forEach((l) => l());
    expect(log.checks).toBe(3);
  });

  it('reloads once when a new worker takes over a page that already had one', () => {
    const { env, check, takeOver, log, listeners } = fakeEnvironment(true);
    keepUpToDate(check, takeOver, env);
    listeners.controller.forEach((l) => l());
    listeners.controller.forEach((l) => l());
    expect(log.reloads).toBe(1);
  });

  it('lets a new version in at start, or back from a long absence with nothing under way', () => {
    const { env, check, takeOver, log, listeners } = fakeEnvironment(true);
    keepUpToDate(check, takeOver, env);
    expect(log.takeOvers).toBe(1);
    const comeBack = (minutes: number) => listeners.return.forEach((l) => l(minutes * 60_000));
    comeBack(1);
    log.busy = true;
    comeBack(10);
    expect(log.takeOvers).toBe(1);
    log.busy = false;
    comeBack(10);
    expect(log.takeOvers).toBe(2);
  });

  it('does not reload on the first visit, when the first worker takes control', () => {
    const { env, check, takeOver, log, listeners } = fakeEnvironment(false);
    keepUpToDate(check, takeOver, env);
    expect(listeners.controller).toHaveLength(0);
    expect(log.reloads).toBe(0);
  });
});
