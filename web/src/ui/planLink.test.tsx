// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Blob as NodeBlob } from 'node:buffer';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tables } from '../data/schema';
import type { DietPlan } from '../domain/diet';
import type { TrainingPlan } from '../domain/trainingPlan';
import { planLink, readPlanLink } from '../transfer/planLink';
import { makeDevice, renderApp } from './testing';

globalThis.Blob = NodeBlob as unknown as typeof Blob; // jsdom's has no streams, which compression needs

afterEach(cleanup);

const id = (n: number) => `0194c1f0-7c00-7000-8000-${String(n).padStart(12, '0')}`;
const squat = { id: id(2), name: 'Barbell Squat', notes: 'Slow', catalogId: 'custom:mine', restSeconds: 90, restAfterSeconds: null, sets: [{ id: id(3), reps: 5, weight: 100 }] };
const legs: TrainingPlan = { id: id(1), name: 'Leg day', recurrence: 'weekly', isActive: true, sessions: { 1: [squat] } };
const diet: DietPlan = {
  id: id(4), name: 'Light week', recurrence: 'daily', isActive: true,
  meals: { 0: [{ id: id(5), name: 'Lunch', time: '13:00', foods: [{ id: id(6), name: 'Rice', quantity: '1 cup', portion: null }] }] },
};
const routeOf = (link: string) => link.slice('https://app.test'.length);

/** Taps "Send a link" on the open plan; the link ends up in the clipboard, as jsdom has no share sheet. */
const sendLink = async (user: ReturnType<typeof userEvent.setup>) => {
  const copied = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  await user.click(await screen.findByRole('button', { name: 'Share' }));
  await user.click(screen.getByRole('button', { name: 'Send a link' }));
  await screen.findByText('Link copied. Paste it in a chat.');
  return copied.mock.calls[0]![0];
};

describe('a plan sent as a link', () => {
  it('is shown first, then copied as a plan of its own, not in use', async () => {
    const user = userEvent.setup();
    const sender = makeDevice();
    await sender.repos.trainingPlans.save(legs);
    const first = renderApp(`/workouts/plan/${legs.id}`, sender);
    const link = await sendLink(user);
    expect(link).toMatch(/^http:\/\/localhost(:\d+)?\/shared#/);
    first.unmount();

    const friend = makeDevice();
    renderApp(link.slice(link.indexOf('/shared')), friend);
    expect(await screen.findByRole('heading', { name: 'Leg day' })).toBeInTheDocument();
    expect(screen.getByText('Barbell Squat')).toBeInTheDocument();
    expect(await friend.store.docs.list(Tables.trainingPlans)).toEqual([]); // looking stores nothing

    await user.click(screen.getByRole('button', { name: 'Copy to my workouts' }));
    await waitFor(async () => expect(await friend.store.docs.list(Tables.trainingPlans)).toHaveLength(1));
    const [copy] = await friend.store.docs.list(Tables.trainingPlans);
    expect(copy).toMatchObject({ name: 'Leg day', isActive: false, sessions: { 1: [{ name: 'Barbell Squat', notes: 'Slow', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] } });
    expect(copy!.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(copy!.id).not.toBe(legs.id);
  });

  it('works for a diet, and when pasted in Open a link', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/food', device);
    await user.click(await screen.findByRole('button', { name: 'Diet actions' }));
    await user.click(screen.getByRole('button', { name: 'Create diet' }));
    await user.click(await screen.findByRole('button', { name: 'Open a link' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Link'), 'K7QM2-X9RTA');
    await user.click(within(dialog).getByRole('button', { name: 'Open' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/not a link to a plan/);
    await user.clear(within(dialog).getByLabelText('Link'));
    await user.paste(`Look: ${(await planLink('https://app.test', 'diet', diet))!}`);
    await user.click(within(dialog).getByRole('button', { name: 'Open' }));
    await user.click(await screen.findByRole('button', { name: 'Copy to my diets' }));
    await waitFor(async () => expect((await device.store.docs.list(Tables.dietPlans))[0]).toMatchObject({ name: 'Light week', isActive: false }));
  });

  it('that is damaged, holds something else or is far too long says so', async () => {
    const link = routeOf((await planLink('https://app.test', 'training', legs))!);
    const forged = (value: unknown) => `/shared#${gzipSync(JSON.stringify(value)).toString('base64url')}`;
    const noPlan = forged({ kind: 'training', payload: { ...legs, sessions: { 1: [{ name: 'No sets' }] } } });
    const huge = forged({ kind: 'training', payload: { ...legs, junk: 'x'.repeat(5_000_000) } });
    for (const route of [link.slice(0, -20), '/shared', noPlan, huge]) {
      renderApp(route);
      expect(await screen.findByText(/This link is broken/)).toBeInTheDocument();
      cleanup();
    }
  });

  it('stays short enough for any chat, or is refused', async () => {
    const plan = (exercises: number, sets: number): TrainingPlan => ({
      ...legs, sessions: Object.fromEntries([1, 2, 3, 4, 5, 6].map((day) => [day, Array.from({ length: exercises }, (_, e) => ({
        ...squat, id: id(day * 1000 + e), name: `Exercise ${day * 31 + e * 17}`, sets: Array.from({ length: sets }, (_, s) => ({ id: crypto.randomUUID(), reps: 8 + s, weight: 40 + e * 2.5 })),
      }))])),
    });
    const link = (await planLink('https://app.test', 'training', plan(8, 4)))!;
    expect(link.length).toBeLessThan(2500);
    expect((await readPlanLink(link.slice(link.indexOf('#'))))?.kind).toBe('training');
    const noise = { ...legs, sessions: { 1: Array.from({ length: 100 }, () => ({ ...squat, notes: crypto.randomUUID().repeat(2) + crypto.randomUUID() })) } };
    expect(await planLink('https://app.test', 'training', noise)).toBeNull();
  });
});
