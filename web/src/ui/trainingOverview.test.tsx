// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { newWorkout } from '../domain/edit';
import { addDays } from '../domain/plan';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(cleanup);

describe('the stats in Profile', () => {
  it('adds up the workouts, and lists sets per muscle', async () => {
    const device = makeDevice();
    const planned = newWorkout(today(), 'Push', [{
      name: 'Bench', notes: '', catalogId: 'Barbell_Bench_Press_-_Medium_Grip', sets: [{ reps: 10, weight: 60 }, { reps: 10, weight: 60 }],
    }]);
    await device.repos.workouts.save({ ...planned, exercises: planned.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })) });
    await device.repos.profile.setWeight(addDays(today(), -60), 90);
    await device.repos.profile.setWeight(addDays(today(), -20), 81);
    await device.repos.profile.setWeight(today(), 80);
    renderApp('/profile', device);

    const totals = await screen.findByRole('region', { name: 'Your training' });
    expect(totals).toHaveTextContent('Workouts1');
    expect(totals).toHaveTextContent('Week streak1');
    expect(totals).toHaveTextContent('Weight 30d-1 kg');
    expect(screen.getByRole('img', { name: 'Trained on 1 day in the last 12 months' })).toBeInTheDocument();
    const muscles = await screen.findByRole('region', { name: 'Muscle balance' });
    expect(within(muscles).getByText('Chest').closest('li')).toHaveTextContent('Chest2');
    expect(within(muscles).getByText('Triceps').closest('li')).toHaveTextContent('Triceps1');
    expect(within(muscles).getByText(/^Not trained:/)).toHaveTextContent('Quads');
  });

  it('opens a day tapped on the grid, or any date typed, even one to come', async () => {
    const user = userEvent.setup();
    renderApp('/profile', makeDevice());
    const activity = await screen.findByRole('region', { name: 'Activity' });
    const open = within(activity).getByRole('link', { name: 'Open day' });
    const earlier = addDays(today(), -40);
    await user.click(activity.querySelector(`[data-date="${earlier}"]`)!);
    expect(within(activity).getByLabelText('Day')).toHaveValue(earlier);
    expect(open).toHaveAttribute('href', `/day/${earlier}`);
    fireEvent.change(within(activity).getByLabelText('Day'), { target: { value: addDays(today(), 3) } });
    await user.click(open);
    expect(await screen.findByText(/Nothing planned for this day/)).toBeInTheDocument();
  });
});
