// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { addDays, mondayOnOrBefore } from '../domain/plan';
import type { ProgressEntry } from '../domain/progress';
import { today } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const bench = (id: string, value: number): ProgressEntry =>
  ({ id, exerciseKey: 'name:panca', exerciseName: 'Panca', catalogId: null, metric: 'weight', value, reps: 1, date: today(), note: '' });

describe('medals', () => {
  it('are listed by name without saying how to earn them, and celebrated once when earned', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/medals', device);
    const locked = (await screen.findByText('GymBro')).closest('li')!;
    expect(locked).toHaveTextContent('?GymBroLocked'); // no hint of what it takes
    await waitFor(() => expect(localStorage.getItem('fit-os.medals-seen')).not.toBeNull());

    await device.repos.progress.save(bench('a', 100));
    const news = await screen.findByRole('dialog', { name: 'New medal!' });
    expect(within(news).getByRole('listitem')).toHaveTextContent('GymBroGold100 kg');
    await user.click(within(news).getByRole('button', { name: 'Great!' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(locked).toHaveTextContent('Gold');

    await device.repos.progress.save(bench('b', 105)); // same tier: nothing new
    await waitFor(() => expect(locked).toHaveTextContent('105 kg'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the weekly recap', () => {
  it('waits on Today until opened, and tells the week', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const day = addDays(mondayOnOrBefore(today()), -7);
    await device.repos.foodLog.saveDay({ date: day, entries: [{ id: 'x', meal: 'Lunch', portion: { grams: 100, food: { id: 'crea:1', name: 'Pasta', brand: null, per100g: { kcal: 350, protein: 12, carbs: 70, fat: 1 }, servingGrams: null } } }] });
    renderApp('/', device);
    await user.click(await screen.findByRole('link', { name: /Your week is ready/ }));
    expect(await screen.findByText('1 day logged')).toBeInTheDocument();
    expect(screen.getByText('+10 points')).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Records' })).not.toBeInTheDocument(); // nothing to tell about them

    cleanup();
    renderApp('/', device);
    await screen.findByRole('heading', { name: 'Today' });
    expect(screen.queryByRole('link', { name: /Your week is ready/ })).not.toBeInTheDocument();
  });
});
