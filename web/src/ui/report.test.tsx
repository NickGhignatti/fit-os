// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION, noteProblem, problemDetails, reportLink } from '../app/problems';
import { renderApp } from './testing';

afterEach(cleanup);

describe('reporting a problem', () => {
  it('fills in a GitHub issue with the words typed and the last error, and shows what goes along', async () => {
    noteProblem(new Error('database is locked'));
    const user = userEvent.setup();
    renderApp('/settings');
    await user.click(await screen.findByRole('button', { name: 'Report a problem' }));
    const report = within(await screen.findByRole('dialog', { name: 'Report a problem' }));
    await user.type(report.getByLabelText('What happened?'), 'Water & food vanish');

    expect(report.getByText(/database is locked/)).toBeInTheDocument();
    const link = new URL(report.getByRole('link', { name: 'Open GitHub' }).getAttribute('href')!);
    expect(link.origin + link.pathname).toBe('https://github.com/NickGhignatti/fit-os/issues/new');
    expect(link.searchParams.get('title')).toBe('Water & food vanish');
    expect(link.searchParams.get('body')).toContain('database is locked');

    await user.click(report.getByRole('button', { name: 'Copy' }));
    expect(await navigator.clipboard.readText()).toBe(link.searchParams.get('body'));
  });

  it('stays short enough for GitHub, however long the words and the error', () => {
    noteProblem(new Error('x\n'.repeat(5000)));
    expect(reportLink('è'.repeat(MAX_DESCRIPTION), problemDetails('abc1234')).length).toBeLessThan(8000);
  });
});
