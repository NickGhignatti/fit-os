// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { newWorkout } from '../domain/edit';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(cleanup);

describe('the overview on the Progress tab', () => {
  it('adds up the workouts, and lists sets per muscle and the lifts reached', async () => {
    const device = makeDevice();
    const planned = newWorkout(today(), 'Push', [{
      name: 'Bench', notes: '', catalogId: 'Barbell_Bench_Press_-_Medium_Grip', sets: [{ reps: 10, weight: 60 }, { reps: 10, weight: 60 }],
    }]);
    await device.repos.workouts.save({ ...planned, exercises: planned.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })) });
    renderApp('/workouts?tab=progress', device);

    const totals = await screen.findByRole('region', { name: 'Your training' });
    expect(totals).toHaveTextContent('Workouts1');
    expect(totals).toHaveTextContent('Streak1 week');
    expect(totals).toHaveTextContent('1,200 kg');
    expect(screen.getByRole('img', { name: 'Trained on 1 day in the last 6 months' })).toBeInTheDocument();
    const muscles = await screen.findByRole('region', { name: 'Muscles trained' });
    expect(within(muscles).getByText('Chest').closest('li')).toHaveTextContent('Chest2');
    expect(within(muscles).getByText('Triceps').closest('li')).toHaveTextContent('Triceps1');
    expect(within(muscles).getByText(/^Not trained:/)).toHaveTextContent('Quads');
    expect(await screen.findByRole('region', { name: 'Progress' })).toHaveTextContent('Weight: 60 kg × 10');
  });
});
