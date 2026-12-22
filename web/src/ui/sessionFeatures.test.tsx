// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { newTrainingPlan, newWorkout } from '../domain/edit';
import { addDays } from '../domain/plan';
import type { ExercisePlan } from '../domain/workout';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(cleanup);

const lift = (name: string, over: Partial<ExercisePlan> = {}): ExercisePlan => ({ name, notes: '', catalogId: null, sets: [{ reps: 5, weight: 50 }, { reps: 5, weight: 50 }], ...over });
const activePlan = (...exercises: ExercisePlan[]) => ({ ...newTrainingPlan('Arms', 'daily', { 0: exercises }), isActive: true });

describe('a plan', () => {
  it('sets a progression, a superset and a warm-up', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = activePlan(lift('Curl'), lift('Dip'));
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);

    await user.click(await screen.findByRole('button', { name: 'Curl options' }));
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const form = await screen.findByRole('dialog', { name: 'Edit exercise' });
    await user.click(within(form).getByLabelText('Superset with the next exercise'));
    await user.click(within(form).getByLabelText('Raise the weight by itself'));
    await user.clear(within(form).getByLabelText('Add kg'));
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(within(form).getByLabelText('Add kg'), '1,25');
    await user.type(within(form).getByLabelText('Top reps (optional)'), '8');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const curl = screen.getByRole('region', { name: 'Curl' });
    await waitFor(() => expect(curl).toHaveTextContent('up to 8 reps, then +1.25 kg'));
    expect(curl).toHaveTextContent('Superset with Dip');

    await user.click(within(curl).getByRole('button', { name: /^Set 1/ }));
    const setForm = await screen.findByRole('dialog', { name: 'Set 1' });
    await user.click(within(setForm).getByRole('radio', { name: 'Warm-up' }));
    await user.click(within(setForm).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(curl).toHaveTextContent('1 × 5 × 50 kg + 1 warm-up'));
  });
});

describe('a session', () => {
  it('alternates a superset, resting after the round, where the reps left are logged', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.trainingPlans.save(activePlan(lift('Curl', { supersetWithNext: true }), lift('Dip')));
    renderApp('/', device);
    await user.click(await screen.findByRole('button', { name: /^Start / }));

    const curl = await screen.findByRole('group', { name: 'Curl' });
    const dip = screen.getByRole('group', { name: 'Dip' });
    expect(curl).toHaveTextContent('Superset with Dip');
    await user.click(within(curl).getByRole('button', { name: 'Set 1 not done' }));
    expect(await screen.findByText('Next: Dip')).toBeInTheDocument();
    expect(screen.queryByRole('timer', { name: 'Rest' })).not.toBeInTheDocument();

    await user.click(within(dip).getByRole('button', { name: 'Set 1 not done' }));
    expect(await within(dip).findByRole('timer', { name: 'Rest' })).toBeInTheDocument();
    await user.click(within(within(dip).getByRole('group', { name: 'Reps left in you' })).getByRole('button', { name: '2' }));
    await waitFor(async () => {
      const [w] = await device.repos.workouts.getWorkouts(today());
      expect(w!.exercises[1]!.sets[0]).toMatchObject({ done: true, rir: 2 });
    });
  });

  it('starts heavier after every set was done last time, and says by how much', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const past = newWorkout(addDays(today(), -7), 'Arms', [lift('Curl')]);
    await device.repos.workouts.save({ ...past, exercises: past.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })) });
    await device.repos.trainingPlans.save(activePlan(lift('Curl', { progression: { stepKg: 2.5, topReps: null } })));
    renderApp('/', device);
    await user.click(await screen.findByRole('button', { name: /^Start / }));
    const curl = await screen.findByRole('group', { name: 'Curl' });
    expect(curl).toHaveTextContent('2 × 5 × 52.5 kg');
    expect(await within(curl).findByText('+2.5 kg')).toBeInTheDocument();
  });
});
