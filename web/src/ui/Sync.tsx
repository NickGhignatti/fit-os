import { useState, type FormEvent } from 'react';
import { useContainer, useStream } from '../app/hooks';
import { newSyncCode, type SyncPhase, type SyncState } from '../sync/sync';
import { formatCode } from '../transfer/code';
import { useToast } from './hooks';
import { ConfirmDialog, Icons, Modal, Tiles } from './kit';
import { ScannerDialog } from './Scanner';
import { QrImage } from './Transfer';

const off: SyncState = { status: 'off' };

/** Whether Sync is on, and how it is going; undefined until known. */
export const useSync = (): SyncState | undefined =>
  useStream((c) => c.sync?.observe() ?? { subscribe: (next) => { next(off); return () => undefined; } });

const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const PHASES: Record<SyncPhase, string> = {
  syncing: 'Syncing…',
  done: 'Up to date.',
  offline: 'Could not reach the server. It will try again by itself; your changes are safe on this device.',
  full: 'There is no more room for your data on the server, so new changes stay on this device only.',
  signedOut: 'Paused: sign in with the account you turned Sync on with.',
  wrongCode: 'Sync was started again on another device, with a new recovery code. Turn it off here, then on again with that code.',
  stopped: 'The synced copy was deleted from another device. Turn Sync off here, or off and on to start again.',
  outdated: 'Another device has a newer version of the app. Close and reopen the app to update it.',
};

/** One line for the Sync box in Settings. */
export const syncLine = (state: SyncState | undefined): string => {
  if (state?.status !== 'on') return 'Same data on all your devices';
  if (state.phase === 'done' || state.phase === 'syncing') return state.at ? `On, last synced at ${time(state.at)}` : 'On';
  return 'Needs a look';
};

const Code = ({ code }: { code: string }) => (
  <>
    <QrImage text={code} />
    <div className="code small" aria-label="Recovery code">{formatCode(code)}</div>
  </>
);

type Step = { at: 'intro' } | { at: 'newCode'; code: string } | { at: 'enterCode' } | { at: 'scan' } | { at: 'startOver' };

/** Turning Sync on: a new recovery code the first time, the same one on every other device. */
const TurnOn = ({ onClose }: { onClose: () => void }) => {
  const sync = useContainer().sync!;
  const [step, setStep] = useState<Step>({ at: 'intro' });
  const [saved, setSaved] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const attempt = async (block: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await block();
    } catch {
      setProblem('Could not reach the server. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };
  const begin = () => attempt(async () => setStep((await sync.hasData()) ? { at: 'enterCode' } : { at: 'newCode', code: newSyncCode() }));
  const turnOn = (code: string) => attempt(async () => {
    const result = await sync.turnOn(code);
    if (result === 'invalidCode') setProblem("That doesn't look like a recovery code. It has 20 letters and digits.");
    if (result === 'wrongCode') setProblem('That is not the code of this data. Look for it on a device where Sync is on.');
  });
  const startOver = () => attempt(async () => {
    await sync.erase();
    setStep({ at: 'newCode', code: newSyncCode() });
  });

  if (step.at === 'scan') {
    return <ScannerDialog title="Scan the recovery code" onClose={() => setStep({ at: 'enterCode' })} onResult={(scanned) => {
      setText(scanned);
      setStep({ at: 'enterCode' });
      void turnOn(scanned);
    }} />;
  }
  if (step.at === 'startOver') {
    return <ConfirmDialog title="Start over?" confirmLabel="Delete and start over" onClose={() => setStep({ at: 'enterCode' })} onConfirm={() => void startOver()}
      message="This deletes the synced copy on the server and makes a new code. What is on this device stays. Data that is only on a device you no longer have cannot be recovered." />;
  }
  return (
    <Modal title="Sync" onClose={onClose}>
      <div className="stack">
        {step.at === 'intro' && (
          <>
            <p className="muted">
              Keeps workouts, food, weight and plans the same on all your devices. Everything is encrypted on this device first:
              we store it, but cannot read it.
            </p>
            <p className="small muted">
              Your weight and food can say something about your health. By turning Sync on you agree that we keep this encrypted
              copy. You can delete it here at any time.
            </p>
          </>
        )}
        {step.at === 'newCode' && (
          <>
            <p className="muted">This is your recovery code. You need it to turn Sync on on another device.</p>
            <Code code={step.code} />
            <p>
              <strong>Write it down or save a picture of it.</strong> If you lose the code and all your devices, nobody can recover the
              data, not even us.
            </p>
            <label className="row">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              <span className="small">I saved my recovery code</span>
            </label>
          </>
        )}
        {step.at === 'enterCode' && (
          <form id="sync-code" className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void turnOn(text); }}>
            <p className="muted">
              Your account already has synced data. On a device where Sync is on, open Sync → <strong>Recovery code</strong>, then scan
              it or type it here. What is on this device is kept and joined with it.
            </p>
            <input className="field" value={text} maxLength={40} placeholder="K7QM2-X9RTA-…" autoCapitalize="characters" autoComplete="off"
              aria-label="Recovery code" onChange={(e) => setText(e.target.value)} />
            <button type="button" className="link small" onClick={() => setStep({ at: 'startOver' })}>I lost the code</button>
          </form>
        )}
        {problem && <p className="danger-text" role="alert">{problem}</p>}
        <div className="actions">
          {step.at === 'enterCode'
            ? <button className="btn secondary" onClick={() => setStep({ at: 'scan' })}>Scan QR</button>
            : <button className="btn secondary" onClick={onClose}>Cancel</button>}
          {step.at === 'intro' && <button className="btn" disabled={busy} onClick={() => void begin()}>Turn on Sync</button>}
          {step.at === 'newCode' && <button className="btn" disabled={busy || !saved} onClick={() => void turnOn(step.code)}>Start syncing</button>}
          {step.at === 'enterCode' && <button type="submit" form="sync-code" className="btn" disabled={busy || text.trim() === ''}>Continue</button>}
        </div>
      </div>
    </Modal>
  );
};

/** While Sync is on: how it is going, the code for the next device, and the ways to stop. */
const SyncOn = ({ state, onClose }: { state: SyncState & { status: 'on' }; onClose: () => void }) => {
  const sync = useContainer().sync!;
  const toast = useToast();
  const [showCode, setShowCode] = useState(false);
  const [erasing, setErasing] = useState(false);

  if (erasing) {
    return <ConfirmDialog title="Delete the synced copy?" confirmLabel="Delete copy" onClose={() => setErasing(false)}
      message="This deletes it from the server and stops Sync on all your devices. Each device keeps the data it has."
      onConfirm={() => void sync.erase().then(() => toast('Synced copy deleted'), () => toast('Could not delete it. Check your connection and try again.'))} />;
  }
  return (
    <Modal title="Sync" onClose={onClose}>
      <div className="stack">
        <p role="status">{PHASES[state.phase]}{state.at && <span className="muted"> Last synced at {time(state.at)}.</span>}</p>
        {showCode && (
          <>
            <Code code={state.code} />
            <p className="small muted">On the other device, sign in with the same account, open Sync and scan this. Keep it private and somewhere safe.</p>
          </>
        )}
        <Tiles actions={[
          { label: 'Sync now', icon: Icons.sync, disabled: state.phase === 'syncing', onSelect: () => void sync.syncNow() },
          { label: showCode ? 'Hide code' : 'Recovery code', line: 'To add another device', icon: Icons.device, onSelect: () => setShowCode(!showCode) },
          { label: 'Turn off here', line: 'This device keeps its data', icon: Icons.pause, onSelect: () => void sync.turnOff() },
          { label: 'Delete synced copy', line: 'From the server, for all devices', icon: Icons.trash, onSelect: () => setErasing(true) },
        ]} />
        <div className="actions"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </Modal>
  );
};

export const SyncDialog = ({ onClose }: { onClose: () => void }) => {
  const state = useSync();
  if (!state) return null;
  return state.status === 'on' ? <SyncOn state={state} onClose={onClose} /> : <TurnOn onClose={onClose} />;
};
