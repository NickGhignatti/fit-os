// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newTrainingPlan, newWorkout } from '../domain/edit';
import { addDays } from '../domain/plan';
import type { ExercisePlan } from '../domain/workout';
import { workoutPath } from './Day';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const lift = (name: string, over: Partial<ExercisePlan> = {}): ExercisePlan => ({ name, notes: '', catalogId: null, sets: [{ reps: 5, weight: 50 }, { reps: 5, weight: 50 }], ...over });
const activePlan = (...exercises: ExercisePlan[]) => ({ ...newTrainingPlan('Arms', 'daily', { 0: exercises }), isActive: true });

describe('a plan', () => {
  it('sets a progression, a superset and a warm-up', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = activePlan(lift('Curl'), lift('Dip'));
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);

    await user.click(await screen.findByRole('button', { name: /^Curl/ }));
    let form = await screen.findByRole('dialog', { name: 'Edit exercise' });
    await user.click(within(form).getByRole('radio', { name: 'More' }));
    await user.click(within(form).getByLabelText('Superset with the next exercise'));
    await user.click(within(form).getByLabelText('Raise the weight by itself'));
    await user.clear(within(form).getByLabelText('Add kg'));
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.type(within(form).getByLabelText('Add kg'), '1,25');
    await user.type(within(form).getByLabelText('Top reps (optional)'), '8');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const curl = () => screen.getByRole('button', { name: /^Curl/ });
    await waitFor(() => expect(curl()).toHaveTextContent('up to 8 reps, then +1.25 kg'));
    expect(curl()).toHaveTextContent('Superset with Dip');

    await user.click(curl());
    form = await screen.findByRole('dialog', { name: 'Edit exercise' });
    await user.click(within(form).getByRole('button', { name: 'Edit each set on its own' }));
    await user.click(within(form).getByRole('button', { name: 'Kind of set 1: Working' }));
    expect(within(form).getByRole('button', { name: 'Kind of set 1: Warm-up' })).toHaveTextContent('W');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(curl()).toHaveTextContent('1 × 5 × 50 kg + 1 warm-up'));
    expect(curl()).toHaveTextContent('up to 8 reps, then +1.25 kg'); // the rest is as it was
  });

  it('edits an exercise with the dialog that adds one, filled in with what it has', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = activePlan(
      lift('Curl', { notes: 'Slow', catalogId: 'Barbell_Squat', restSeconds: 45 }),
      lift('Push', { sets: [{ reps: 5, weight: null, seconds: 5 }, { reps: 5, weight: null, seconds: 5, kind: 'warmup' }] }),
    );
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);
    const saved = async () => (await device.repos.trainingPlans.getPlan(plan.id))!.sessions[0]!;
    const open = async (name: RegExp) => {
      await user.click(await screen.findByRole('button', { name }));
      return screen.findByRole('dialog', { name: 'Edit exercise' });
    };

    let form = await open(/^Curl/);
    expect(within(form).getByLabelText('Sets')).toHaveValue('2');
    expect(within(form).getByLabelText('Notes')).toHaveValue('Slow');
    await user.click(within(form).getByRole('button', { name: 'More: Sets' }));
    await user.click(within(form).getByRole('button', { name: 'More: kg' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await saved())[0]!.sets.map((s) => [s.reps, s.weight])).toEqual(Array(3).fill([5, 52.5])));
    expect((await saved())[0]).toMatchObject({ id: plan.sessions[0]![0]!.id, name: 'Curl', notes: 'Slow', catalogId: 'Barbell_Squat', restSeconds: 45 });

    form = await open(/^Push/); // sets that differ open one by one, and saving keeps what the steppers don't show
    expect(within(form).getByRole('button', { name: 'Kind of set 2: Warm-up' })).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'More: Seconds, set 1' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await saved())[1]!.sets.map((s) => [s.reps, s.seconds, s.kind])).toEqual([[5, 10, null], [5, 5, 'warmup']]));

    form = await open(/^Push/); // tapping outside goes back without saving
    await user.click(within(form).getByRole('button', { name: 'More: Sets' }));
    await user.click(form.parentElement!);
    expect(form).not.toBeInTheDocument();
    expect((await saved())[1]!.sets).toHaveLength(2);

    form = await open(/^Push/);
    await user.click(within(form).getByRole('button', { name: 'Delete exercise' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Delete exercise?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await saved()).toHaveLength(1));
  });
});

describe('a weekly plan', () => {
  it('changes one day only, and syncs the other days with the same workout when asked', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Push', 'weekly', { 1: [lift('Bench'), lift('Dip')], 3: [lift('Squat')], 4: [lift('Bench'), lift('Dip')] });
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);
    const reps = async (day: number) => (await device.repos.trainingPlans.getPlan(plan.id))!.sessions[day]!.map((e) => [e.name, e.sets.length]);

    await user.click(await screen.findByRole('link', { name: 'Monday' }));
    expect(await screen.findByRole('heading', { name: 'Push - Monday' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Sync/ })).not.toBeInTheDocument(); // Monday and Thursday already match

    await user.click(screen.getByRole('button', { name: /^Bench/ }));
    const form = await screen.findByRole('dialog', { name: 'Edit exercise' });
    await user.click(within(form).getByRole('button', { name: 'More: Sets' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await reps(1)).toEqual([['Bench', 3], ['Dip', 2]]));
    expect(await reps(4)).toEqual([['Bench', 2], ['Dip', 2]]);

    await user.click(await screen.findByRole('button', { name: 'Sync Thursday' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Sync Thursday too?' })).getByRole('button', { name: 'Sync' }));
    await waitFor(async () => expect(await reps(4)).toEqual([['Bench', 3], ['Dip', 2]]));
    expect(await reps(3)).toEqual([['Squat', 2]]);
    const { sessions } = (await device.repos.trainingPlans.getPlan(plan.id))!;
    expect(sessions[4]![0]!.id).not.toBe(sessions[1]![0]!.id); // copies, so a later edit stays on its day
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Sync/ })).not.toBeInTheDocument());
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

it('keeps the screen on during a workout, and beeps when a rest is over', async () => {
  const beeps = vi.fn();
  const node = { connect: () => node, frequency: {}, gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, start: beeps, stop: vi.fn() };
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = 0;
    createOscillator = () => node;
    createGain = () => node;
  });
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release }));
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });

  const user = userEvent.setup();
  const device = makeDevice();
  const workout = newWorkout(today(), 'Arms', [lift('Curl', { restSeconds: 1 })]);
  await device.repos.workouts.save(workout);
  const { unmount } = renderApp(workoutPath(today(), workout.id), device);

  await screen.findByRole('timer', { name: 'Workout time' });
  expect(request).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Start stopwatch' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));

  await user.click(screen.getByRole('button', { name: 'Set 1 not done' }));
  await screen.findByRole('timer', { name: 'Rest' });
  expect(beeps).not.toHaveBeenCalled();
  await waitFor(() => expect(beeps).toHaveBeenCalledTimes(2), { timeout: 3000 });

  unmount();
  await waitFor(() => expect(release).toHaveBeenCalled());
  Reflect.deleteProperty(navigator, 'wakeLock');
});
