// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;

const pick = async (user: User, name: string) => {
  const search = await screen.findByRole('searchbox', { name: 'Search exercises' });
  await user.clear(search);
  await user.type(search, name);
  await user.click((await screen.findAllByRole('button', { name: new RegExp(`^${name}`) }))[0]!);
  return screen.findByRole('dialog', { name: 'Add exercise' });
};

/** Spins a wheel to its row number [row], as a finger would. */
const spin = (wheel: HTMLElement, row: number) => { wheel.scrollTop = row * 40; fireEvent.scroll(wheel); };

describe('adding an exercise', () => {
  it('shows the muscles it works, and sets sets, reps, kg and rests with buttons and wheels', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp(`/exercises/pick?date=${today()}`, device);
    const form = await pick(user, 'Barbell Squat');
    const map = within(form).getByRole('img', { name: 'Muscles worked' });
    expect((map.querySelector('[data-muscle="quadriceps"]') as SVGElement).style.getPropertyValue('--level')).toBe('100%');

    await user.click(within(form).getByRole('button', { name: 'More: Sets' }));
    await user.click(within(form).getByRole('button', { name: 'Less: Reps' }));
    await user.click(within(form).getByRole('button', { name: 'More: kg' }));
    await user.click(within(form).getByRole('button', { name: 'More: kg' }));
    await user.click(within(form).getByRole('button', { name: /^Rest between sets/ }));
    const rest = within(form).getByRole('group', { name: 'Rest between sets' });
    spin(within(rest).getByRole('spinbutton', { name: 'Minutes' }), 2);
    spin(within(rest).getByRole('spinbutton', { name: 'Seconds' }), 3); // every 5 seconds: 15
    expect(within(form).getByRole('button', { name: /^Rest between sets/ })).toHaveTextContent('2m 15s');
    await user.click(within(form).getByRole('button', { name: 'Add' }));

    await waitFor(async () => {
      const [w] = await device.repos.workouts.getWorkouts(today());
      expect(w!.exercises[0]!.restSeconds).toBe(135);
      expect(w!.exercises[0]!.sets.map((s) => [s.plannedReps, s.plannedWeight, s.plannedSeconds])).toEqual(Array(4).fill([9, 5, null]));
    });
  });

  it('takes a hold in time, and goes back to the reps it had', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp(`/exercises/pick?date=${today()}`, device);
    const form = await pick(user, 'Plank');
    await user.click(within(form).getByRole('radio', { name: 'Time' }));
    expect(within(form).getByLabelText('Reps')).toHaveValue('1');
    await user.click(within(form).getByRole('radio', { name: 'Reps' }));
    expect(within(form).getByLabelText('Reps')).toHaveValue('10');
    await user.click(within(form).getByRole('radio', { name: 'Time' }));
    const seconds = within(form).getByRole('spinbutton', { name: 'Seconds' });
    spin(seconds, 0);
    expect(within(form).getByRole('button', { name: 'Add' })).toBeDisabled(); // no time at all
    spin(seconds, 44);
    fireEvent.keyDown(seconds, { key: 'ArrowUp' });
    await user.click(within(form).getByRole('button', { name: 'Add' }));
    await waitFor(async () => {
      const [w] = await device.repos.workouts.getWorkouts(today());
      expect(w!.exercises[0]!.sets[0]).toMatchObject({ plannedReps: 1, plannedSeconds: 45, plannedWeight: null });
    });
  });

  it('adds several in a row to the same new workout', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp(`/exercises/pick?date=${today()}`, device);
    await user.click(within(await pick(user, 'Plank')).getByRole('button', { name: 'Add and pick another' }));
    expect(await screen.findByText('1 added: Plank')).toBeInTheDocument();
    await user.click(within(await pick(user, 'Pullups')).getByRole('button', { name: 'Add and pick another' }));
    expect(await screen.findByText('2 added: Plank, Pullups')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    const workouts = await device.repos.workouts.getWorkouts(today());
    expect(workouts.map((w) => w.exercises.map((e) => e.name))).toEqual([['Plank', 'Pullups']]);
  });
});
