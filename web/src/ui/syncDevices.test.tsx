// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeCommunity } from '../community/fake';
import { Tables } from '../data/schema';
import { newTrainingPlan } from '../domain/edit';
import { InMemorySyncServer } from '../sync/fake';
import { InMemoryDeviceLinks } from '../transfer/fake';
import { makeDevice, openAccount, renderApp } from './testing';

// jsdom lacks WebCrypto and Blob streams, which the encryption needs; Node has both.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
globalThis.Blob = NodeBlob as unknown as typeof Blob;

afterEach(cleanup);

const phone = async (server: InMemorySyncServer) => {
  const community = new FakeCommunity(new InMemoryDeviceLinks(() => null), server);
  community.nextUser = 'nick';
  await community.signInWithGoogle();
  return makeDevice(null, community);
};

const openSync = async (user: ReturnType<typeof userEvent.setup>, device: ReturnType<typeof makeDevice>) => {
  renderApp('/settings', device);
  await openAccount(user);
  await user.click(await screen.findByRole('button', { name: 'Sync' }));
  return screen.findByRole('dialog', { name: 'Sync' });
};

describe('Sync in Settings', () => {
  it('gives a recovery code on the first phone, and asks for it on the second', async () => {
    const user = userEvent.setup();
    const server = new InMemorySyncServer();
    const first = await phone(server);
    await first.repos.trainingPlans.save(newTrainingPlan('Strength', 'daily', {}));

    let dialog = await openSync(user, first);
    expect(dialog).toHaveTextContent(/cannot read it/);
    await user.click(within(dialog).getByRole('button', { name: 'Turn on Sync' }));
    const code = (await within(dialog).findByLabelText('Recovery code')).textContent!;
    expect(code).toMatch(/^(\w{5}-){3}\w{5}$/);
    expect(within(dialog).getByRole('button', { name: 'Start syncing' })).toBeDisabled(); // not before it is saved
    await user.click(within(dialog).getByLabelText('I saved my recovery code'));
    await user.click(within(dialog).getByRole('button', { name: 'Start syncing' }));
    expect(await screen.findByText(/Up to date/)).toBeInTheDocument();
    cleanup();

    const second = await phone(server);
    dialog = await openSync(user, second);
    await user.click(within(dialog).getByRole('button', { name: 'Turn on Sync' }));
    const field = await within(dialog).findByLabelText('Recovery code');
    await user.type(field, 'AAAAA-AAAAA-AAAAA-AAAAA');
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/not the code of this data/);
    await user.clear(field);
    await user.type(field, code.toLowerCase());
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/Up to date/)).toBeInTheDocument();
    expect((await second.store.direct.list(Tables.trainingPlans)).map((p) => p.name)).toEqual(['Strength']);

    // Deleting the copy asks first, empties the server and leaves the phone as it is.
    await user.click(screen.getByRole('button', { name: 'Delete synced copy' }));
    await user.click(await screen.findByRole('button', { name: 'Delete copy' }));
    await waitFor(() => expect(server.blocksOf('id-nick')).toEqual([]));
    expect(await second.store.direct.list(Tables.trainingPlans)).toHaveLength(1);
  });
});
