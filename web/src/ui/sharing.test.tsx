// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SupabaseExerciseContributions } from '../data/exerciseContributions';
import type { CustomExercise } from '../domain/catalog';
import { makeDevice, renderApp } from './testing';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;

const sharingDevice = () => {
  const sent: string[] = [];
  return { sent, device: { ...makeDevice(), exerciseContributions: { send: async (e: CustomExercise) => { sent.push(e.name); } } } };
};

const openForm = async (user: User) => {
  await user.click(await screen.findByRole('button', { name: 'Add your own exercise' }));
  return screen.findByRole('dialog', { name: 'New exercise' });
};
const add = async (user: User, name: string) => {
  const form = await openForm(user);
  await user.type(within(form).getByLabelText('Name'), name);
  await user.click(within(form).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New exercise' })).not.toBeInTheDocument());
};

describe('sharing exercises', () => {
  it('sends nothing until turned on, even by someone who shares meal photos', async () => {
    const user = userEvent.setup();
    localStorage.setItem('fit-os.share-meal-photos', 'yes');
    const { sent, device } = sharingDevice();
    renderApp('/workouts?tab=library', device);
    await add(user, 'Private lift');
    expect(sent).toEqual([]);
  });

  it('is turned on in Settings, then sends each new exercise', async () => {
    const user = userEvent.setup();
    const { sent, device } = sharingDevice();
    const settings = renderApp('/settings', device);
    await user.click(await screen.findByRole('checkbox', { name: 'Share exercises you add to grow the catalogue' }));
    settings.unmount();

    renderApp('/workouts?tab=library', device);
    await add(user, 'Sled push');
    expect(sent).toEqual(['Sled push']);
    const form = await openForm(user);
    await user.click(within(form).getByRole('checkbox', { name: 'Share the exercises I add' })); // off, for good
    await user.click(within(form).getByRole('button', { name: 'Cancel' }));
    await add(user, 'Sled pull');
    expect(sent).toEqual(['Sled push']);
  });

  it('leaves the notes out of what is sent', async () => {
    const bodies: unknown[] = [];
    const fakeFetch = async (_url: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response(null, { status: 204 }); };
    await new SupabaseExerciseContributions('https://db.invalid', 'sb_publishable_x', fakeFetch as typeof fetch)
      .send({ id: 'custom:1', name: 'Sled push', muscle: 'quadriceps', secondaryMuscles: ['glutes'], equipment: 'other', notes: 'my bad knee' });
    expect(bodies).toEqual([{ p_name: 'Sled push', p_muscle: 'quadriceps', p_secondary_muscles: ['glutes'], p_equipment: 'other' }]);
  });
});
