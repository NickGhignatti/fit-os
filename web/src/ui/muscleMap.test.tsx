// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MUSCLES, type Muscle } from '../domain/catalog';
import { BODY_BACK, BODY_FRONT } from './bodyPaths';
import { renderApp } from './testing';

afterEach(cleanup);

const levelOf = (map: HTMLElement, muscle: Muscle) =>
  (map.querySelector(`[data-muscle="${muscle}"]`) as SVGPathElement).style.getPropertyValue('--level');

describe('the muscle map', () => {
  it('draws every muscle the library knows', () => {
    const drawn = new Set([...BODY_FRONT, ...BODY_BACK].map(([muscle]) => muscle));
    expect(MUSCLES.filter((m) => !drawn.has(m))).toEqual([]);
  });

  it('colours the main muscles of an exercise more than the others', async () => {
    renderApp('/exercises/Barbell_Bench_Press_-_Medium_Grip');
    const map = await screen.findByRole('img', { name: 'Muscles worked' });
    expect(levelOf(map, 'chest')).toBe('100%');
    expect(levelOf(map, 'triceps')).toBe('40%');
    expect(levelOf(map, 'quadriceps')).toBe('0%');
  });

  it('sets the muscles of an exercise you make up: the main one first, then those that help', async () => {
    const user = userEvent.setup();
    const { device } = renderApp('/workouts?tab=library');
    await user.click(await screen.findByRole('button', { name: 'Add your own exercise' }));
    const form = await screen.findByRole('dialog', { name: 'New exercise' });
    await user.type(within(form).getByLabelText('Name'), 'Sled push');
    const map = within(form).getByRole('img', { name: 'Tap the muscles this exercise works' });
    const tap = (m: Muscle) => user.click(map.querySelector(`[data-muscle="${m}"]`)!);
    await tap('quadriceps');
    await tap('glutes');
    await tap('calves');
    await tap('calves'); // off again
    expect(within(form).getByLabelText('Main muscle (optional)')).toHaveValue('quadriceps');
    await user.selectOptions(within(form).getByLabelText('Also works (optional)'), 'Hamstrings');
    expect([levelOf(map, 'quadriceps'), levelOf(map, 'glutes'), levelOf(map, 'calves')]).toEqual(['100%', '40%', '0%']);
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await device.repos.customExercises.getAll()).toEqual([
      expect.objectContaining({ name: 'Sled push', muscle: 'quadriceps', secondaryMuscles: ['glutes', 'hamstrings'] }),
    ]));
  });

  it('filters the library by the muscle tapped, and tapping it again clears it', async () => {
    const user = userEvent.setup();
    renderApp('/workouts?tab=library');
    await user.click(await screen.findByRole('button', { name: 'Filters' }));
    const map = await screen.findByRole('img', { name: 'Tap a muscle to see its exercises' });
    const calves = map.querySelector('[data-muscle="calves"]')!;
    await user.click(calves);
    expect(screen.getByRole('button', { name: 'Remove filter Calves' })).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Muscle' })).getByRole('button', { name: 'Calves' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(calves);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove filter Calves' })).not.toBeInTheDocument());
  });
});
