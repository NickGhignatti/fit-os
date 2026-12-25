import { useState, type FormEvent } from 'react';
import { Trans } from 'react-i18next';
import { useContainer, useStream } from '../app/hooks';
import { t } from '../i18n';
import { newSyncCode, type SyncState } from '../sync/sync';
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

/** One line for the Sync box in Settings. */
export const syncLine = (state: SyncState | undefined): string => {
  if (state?.status !== 'on') return t('sync.lineOff');
  if (state.phase === 'done' || state.phase === 'syncing') return state.at ? t('sync.lineOnSince', { time: time(state.at) }) : t('sync.lineOn');
  return t('sync.lineProblem');
};

const Code = ({ code }: { code: string }) => (
  <>
    <QrImage text={code} />
    <div className="code" aria-label={t('sync.recoveryCode')}>{formatCode(code)}</div>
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
      setProblem(t('sync.unreachable'));
    } finally {
      setBusy(false);
    }
  };
  const begin = () => attempt(async () => setStep((await sync.hasData()) ? { at: 'enterCode' } : { at: 'newCode', code: newSyncCode() }));
  const turnOn = (code: string) => attempt(async () => {
    const result = await sync.turnOn(code);
    if (result === 'invalidCode') setProblem(t('sync.invalidCode'));
    if (result === 'wrongCode') setProblem(t('sync.wrongCode'));
  });
  const startOver = () => attempt(async () => {
    await sync.erase();
    setStep({ at: 'newCode', code: newSyncCode() });
  });

  if (step.at === 'scan') {
    return <ScannerDialog title={t('sync.scanTitle')} onClose={() => setStep({ at: 'enterCode' })} onResult={(scanned) => {
      setText(scanned);
      setStep({ at: 'enterCode' });
      void turnOn(scanned);
    }} />;
  }
  if (step.at === 'startOver') {
    return <ConfirmDialog title={t('sync.startOverTitle')} confirmLabel={t('sync.startOverConfirm')} onClose={() => setStep({ at: 'enterCode' })} onConfirm={() => void startOver()}
      message={t('sync.startOverMessage')} />;
  }
  return (
    <Modal title={t('sync.title')} onClose={onClose}>
      <div className="stack">
        {step.at === 'intro' && (
          <>
            <p className="muted">
              {t('sync.intro')}
            </p>
            <p className="small muted">
              {t('sync.consent')}
            </p>
          </>
        )}
        {step.at === 'newCode' && (
          <>
            <p className="muted">{t('sync.newCode')}</p>
            <Code code={step.code} />
            <p>
              <Trans i18nKey="sync.saveCode" t={t} components={{ strong: <strong /> }} />
            </p>
            <label className="row">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              <span className="small">{t('sync.codeSaved')}</span>
            </label>
          </>
        )}
        {step.at === 'enterCode' && (
          <form id="sync-code" className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void turnOn(text); }}>
            <p className="muted">
              <Trans i18nKey="sync.enterCode" t={t} components={{ strong: <strong /> }} />
            </p>
            <input className="field" value={text} maxLength={40} placeholder="K7QM2-X9RTA-…" autoCapitalize="characters" autoComplete="off"
              aria-label={t('sync.recoveryCode')} onChange={(e) => setText(e.target.value)} />
            <button type="button" className="link small" onClick={() => setStep({ at: 'startOver' })}>{t('sync.lostCode')}</button>
          </form>
        )}
        {problem && <p className="danger-text" role="alert">{problem}</p>}
        <div className="actions">
          {step.at === 'enterCode'
            ? <button className="btn secondary" onClick={() => setStep({ at: 'scan' })}>{t('sync.scanQr')}</button>
            : <button className="btn secondary" onClick={onClose}>{t('common.cancel')}</button>}
          {step.at === 'intro' && <button className="btn" disabled={busy} onClick={() => void begin()}>{t('sync.turnOn')}</button>}
          {step.at === 'newCode' && <button className="btn" disabled={busy || !saved} onClick={() => void turnOn(step.code)}>{t('sync.start')}</button>}
          {step.at === 'enterCode' && <button type="submit" form="sync-code" className="btn" disabled={busy || text.trim() === ''}>{t('sync.continue')}</button>}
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
    return <ConfirmDialog title={t('sync.eraseTitle')} confirmLabel={t('sync.eraseConfirm')} onClose={() => setErasing(false)}
      message={t('sync.eraseMessage')}
      onConfirm={() => void sync.erase().then(() => toast(t('sync.erased')), () => toast(t('sync.eraseFailed')))} />;
  }
  return (
    <Modal title={t('sync.title')} onClose={onClose}>
      <div className="stack">
        <p role="status">{t(`sync.phase.${state.phase}`)}{state.at && <span className="muted"> {t('sync.lastSynced', { time: time(state.at) })}</span>}</p>
        {showCode && (
          <>
            <Code code={state.code} />
            <p className="small muted">{t('sync.showCodeAbout')}</p>
          </>
        )}
        <Tiles actions={[
          { label: t('sync.syncNow'), icon: Icons.sync, disabled: state.phase === 'syncing', onSelect: () => void sync.syncNow() },
          { label: showCode ? t('sync.hideCode') : t('sync.recoveryCode'), line: t('sync.recoveryCodeAbout'), icon: Icons.device, onSelect: () => setShowCode(!showCode) },
          { label: t('sync.turnOff'), line: t('sync.turnOffAbout'), icon: Icons.pause, onSelect: () => void sync.turnOff() },
          { label: t('sync.erase'), line: t('sync.eraseAbout'), icon: Icons.trash, onSelect: () => setErasing(true) },
        ]} />
        <div className="actions"><button className="btn" onClick={onClose}>{t('common.close')}</button></div>
      </div>
    </Modal>
  );
};

export const SyncDialog = ({ onClose }: { onClose: () => void }) => {
  const state = useSync();
  if (!state) return null;
  return state.status === 'on' ? <SyncOn state={state} onClose={onClose} /> : <TurnOn onClose={onClose} />;
};
