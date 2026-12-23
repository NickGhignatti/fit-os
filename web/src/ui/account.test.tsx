// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { Tables } from '../data/schema';
import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeAccounts } from '../account/fake';
import { newTrainingPlan } from '../domain/edit';
import { CONTACT_EMAIL } from './Legal';
import { makeDevice, openAccount, renderApp } from './testing';

afterEach(cleanup);

const dialog = (name: string | RegExp) => screen.findByRole('dialog', { name });
const signIn = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /Sign in with Google/ }));
  const prompt = await dialog('Sign in');
  await user.click(within(prompt).getByLabelText(/I am at least 16/));
  await user.click(within(prompt).getByRole('button', { name: /Sign in with Google/ }));
};

describe('builds without accounts', () => {
  it('show no account section', async () => {
    renderApp('/settings', makeDevice());
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Account' })).not.toBeInTheDocument();
  });
});

describe('signing in with Google', () => {
  it('needs explicit agreement first, then shows which Google account is in use', async () => {
    const user = userEvent.setup();
    const fake = new FakeAccounts();
    renderApp('/settings', makeDevice(null, fake));

    const account = await screen.findByRole('region', { name: 'Account' });
    expect(account).toHaveTextContent('Not needed to use the app');
    await user.click(within(account).getByRole('button', { name: /Sign in with Google/ }));

    const prompt = await dialog('Sign in');
    expect(prompt).toHaveTextContent(/never show your name, email or photo to other people/);
    expect(within(prompt).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
    expect(within(prompt).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    const go = within(prompt).getByRole('button', { name: /Sign in with Google/ });
    expect(go).toBeDisabled(); // not before agreeing
    expect(fake.signInRequests).toBe(0);

    await user.click(within(prompt).getByLabelText(/I am at least 16/));
    await user.click(go);

    expect(await screen.findByText('alice@example.com')).toBeInTheDocument();
    expect(fake.signInRequests).toBe(1);
  });

  it('lets a signed-in user sign out again', async () => {
    const user = userEvent.setup();
    renderApp('/settings', makeDevice(null, new FakeAccounts()));
    await signIn(user);
    await openAccount(user);
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: /Sign in with Google/ })).toBeInTheDocument();
  });

});

describe('the account card', () => {
  it('starts folded to who you are, unfolds to what an account can do, and is folded again next time', async () => {
    const user = userEvent.setup();
    const fake = new FakeAccounts();
    fake.nextUser = 'nick';
    await fake.signInWithGoogle();
    renderApp('/settings', makeDevice(null, fake));

    const toggle = await screen.findByRole('button', { name: 'Account options' });
    expect(toggle).toHaveTextContent('nick@example.com');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Sync' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    for (const name of ['Sync', 'Sign out', 'Delete account']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    cleanup();

    renderApp('/settings', makeDevice(null, fake)); // later, folded again
    expect(await screen.findByRole('button', { name: 'Account options' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
  });
});

describe('deleting the account', () => {
  it('asks for confirmation, then removes the account', async () => {
    const user = userEvent.setup();
    const fake = new FakeAccounts();
    renderApp('/settings', makeDevice(null, fake));
    await signIn(user);

    await openAccount(user);
    await user.click(await screen.findByRole('button', { name: 'Delete account' }));
    const confirm = await dialog('Delete your account?');
    expect(confirm).toHaveTextContent(/permanently removes your account and the synced copy/);
    expect(confirm).toHaveTextContent(/workouts, food and weight on this device are not touched/);
    await user.click(within(confirm).getByRole('button', { name: 'Delete account' }));

    expect(await screen.findByText('Account deleted')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Sign in with Google/ })).toBeInTheDocument();
  });

  it('keeps the data on the device when the account is deleted', async () => {
    const user = userEvent.setup();
    const fake = new FakeAccounts();
    const device = makeDevice(null, fake);
    await device.repos.trainingPlans.save(newTrainingPlan('Local plan', 'daily'));
    renderApp('/settings', device);
    await signIn(user);
    await openAccount(user);
    await user.click(await screen.findByRole('button', { name: 'Delete account' }));
    await user.click(within(await dialog('Delete your account?')).getByRole('button', { name: 'Delete account' }));
    await screen.findByText('Account deleted');
    expect((await device.store.direct.list(Tables.trainingPlans)).length).toBe(1);
  });
});

describe('legal pages', () => {
  it('publish a Privacy Policy that matches what the app does, with the contact address', async () => {
    renderApp('/privacy', makeDevice());
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();
    const page = document.querySelector('.legal')!;
    for (const topic of ['Who is responsible', 'stay on your device', 'Signing in with Google', 'Open Food Facts', 'Cloudflare', 'Supabase', 'jsDelivr', 'Your rights', 'Children', 'Cookies']) {
      expect(page.textContent).toContain(topic);
    }
    expect(page.textContent).toContain('Limited Use');
    expect(within(page as HTMLElement).getAllByRole('link', { name: CONTACT_EMAIL })[0]).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });

  it('publish Terms that include the not-medical-advice notice', async () => {
    renderApp('/terms', makeDevice());
    expect(await screen.findByRole('heading', { name: 'Terms of Service' })).toBeInTheDocument();
    const text = document.querySelector('.legal')!.textContent!;
    expect(text).toContain('not medical, dietetic or fitness-professional advice');
    expect(text).toContain('eating disorder');
    expect(text).toContain('at least 16');
  });

  it('are reachable from the account card', async () => {
    renderApp('/settings', makeDevice(null, new FakeAccounts()));
    const account = await screen.findByRole('region', { name: 'Account' });
    expect(account).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Privacy Policy' })[0]).toHaveAttribute('href', '/privacy');
  });
});

describe('the order of the settings page', () => {
  const sections = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

  it('puts the account on top, then your data', async () => {
    renderApp('/settings', makeDevice(null, new FakeAccounts()));
    await screen.findByRole('region', { name: 'Account' });
    expect(sections()).toEqual(['Account', 'Your data']);
    // the legal links close the page, after the data section
    const links = screen.getAllByRole('link', { name: 'Privacy Policy' });
    expect(links.at(-1)!.compareDocumentPosition(screen.getByRole('heading', { name: 'Your data' })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('shows who is signed in on Profile, where Google sends you back', async () => {
    const fake = new FakeAccounts();
    await fake.signInWithGoogle();
    renderApp('/profile', makeDevice(null, fake));
    expect(await screen.findByText('alice@example.com')).toBeInTheDocument();
  });
});
