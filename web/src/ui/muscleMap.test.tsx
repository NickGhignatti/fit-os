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
