// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../i18n';
import { dateTitle, dayInText, formatKg, mealFromLabel, mealLabel } from './format';
import { makeDevice, renderApp } from './testing';

afterEach(() => {
  cleanup();
  setLanguage('en');
  localStorage.clear();
});

describe('the language', () => {
  it('is picked in Settings, changes the screen at once and is remembered', async () => {
    const user = userEvent.setup();
    renderApp('/settings', makeDevice());
    await user.click(within(await screen.findByRole('radiogroup', { name: 'Language' })).getByRole('radio', { name: 'Italiano' }));

    expect(await screen.findByRole('heading', { name: 'Impostazioni' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Italiano' })).toBeChecked();
    expect(document.documentElement.lang).toBe('it');
    expect(localStorage.getItem('language')).toBe('it');
  });

  it('shows the usual meals translated, but keeps the names they are stored under', async () => {
    act(() => setLanguage('it'));
    expect(mealLabel('Breakfast')).toBe('Colazione');
    expect(mealFromLabel('Colazione')).toBe('Breakfast');
    expect(mealLabel('Post workout')).toBe('Post workout');
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/tracker', device);
    await user.click(await screen.findByRole('button', { name: 'Registra alimento' }));
    await user.click(await screen.findByRole('button', { name: 'Pasti al giorno' }));
    const dialog = await screen.findByRole('dialog', { name: 'Pasti al giorno' });
    expect(within(dialog).getByLabelText('Pasto 1')).toHaveValue('Colazione');
    await user.clear(within(dialog).getByLabelText('Pasto 3'));
    await user.type(within(dialog).getByLabelText('Pasto 3'), 'Post workout');
    await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
    let stored: readonly string[] | null | undefined;
    const stop = device.repos.profile.observeProfile().subscribe((profile) => { stored = profile.mealNames; });
    await waitFor(() => expect(stored).toEqual(['Breakfast', 'Lunch', 'Post workout', 'Dinner']));
    stop();
  });

  it('writes numbers and dates its own way', () => {
    act(() => setLanguage('it'));
    expect(formatKg(62.5)).toBe('62,5 kg');
    expect(dateTitle('2026-10-17')).toBe('Sabato 17 ottobre');
    expect(dayInText(1)).toBe('lunedì');
  });
});
