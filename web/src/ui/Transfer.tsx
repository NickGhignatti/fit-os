import QRCode from 'qrcode';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import { backupSummary, restoreBackup, type Backup } from '../data/backup';
import { readFileContents } from '../data/importFile';
import { importEnvelope, prepareTrainingPlan, storeTrainingPlan, type PlanPreparation } from '../data/importItem';
import { fixPrompt } from '../data/importProblems';
import { catalogLinker } from '../domain/catalog';
import { planLink, type PlanKind } from '../transfer/planLink';
import { envelopeFile, type TransferKind } from '../transfer/transfer';
import type { DietPlan } from '../domain/diet';
import type { TrainingPlan } from '../domain/trainingPlan';
import { useToast } from './hooks';
import { PlanReview } from './PlanReview';
import { ConfirmDialog, Empty, Icons, Modal, Tiles, PageHeader, type FabAction } from './kit';

const KIND_LABEL: Record<TransferKind, string> = {
  training_plan: 'workout plan', diet_plan: 'diet', workout: 'workout', food_log_day: 'food log',
};

export const QrImage = ({ text, alt = 'QR code of the code below' }: { text: string; alt?: string }) => {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(text, { margin: 1, width: 240, errorCorrectionLevel: 'M' }).then((u) => current && setUrl(u), () => undefined);
    return () => {
      current = false;
    };
  }, [text]);
  return url ? <img src={url} width={240} height={240} alt={alt} style={{ display: 'block', margin: '0 auto' }} /> : null;
};

/** Opens a plan from a pasted link: on an iPhone a tapped link goes to Safari, not to the app on the Home Screen. */
const OpenLinkDialog = ({ onClose }: { onClose: () => void }) => {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const link = /\/shared(#[\w-]+)/.exec(text);
    if (link) navigate(`/shared${link[1]}`);
    else setWrong(true);
  };
  return (
    <Modal title="Open a link" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <p className="muted">Paste a link to a workout or a diet. You see the plan first, then choose whether to copy it.</p>
        <input className="field" value={text} autoCapitalize="none" autoComplete="off" aria-label="Link" onChange={(e) => setText(e.target.value)} />
        {wrong && <p className="danger-text" role="alert">That is not a link to a plan. Copy the whole message and paste it here.</p>}
        <div className="actions">
          <button type="submit" className="btn" disabled={text.trim() === ''}>Open</button>
        </div>
      </form>
    </Modal>
  );
};

/** The "Open a link" action of a +, and the dialog it opens while open. */
export const useOpenLinkAction = (): [FabAction, ReactNode] => {
  const [open, setOpen] = useState(false);
  return [
    { label: 'Open a link', icon: Icons.receive, onSelect: () => setOpen(true) },
    open && <OpenLinkDialog onClose={() => setOpen(false)} />,
  ];
};

/** How a file handed out is named and typed. */
export interface FileFormat {
  readonly extension: string;
  readonly type: string;
}

/**
 * Items and backups. The content is JSON, but Chrome on Android shares only a short list of file
 * types (images, PDF, plain text…), and .json is not on it: a .json file makes share() fail. So
 * the file is plain text, and the app tells what it holds from the content, not the name.
 */
export const FITOS_FILE: FileFormat = { extension: 'fitos.txt', type: 'text/plain' };

/** A table for spreadsheets. Where a browser cannot share it, it is downloaded instead. */
export const CSV_FILE: FileFormat = { extension: 'csv', type: 'text/csv' };

/** Saves [text] as a file through the browser's download. */
const download = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** The file's name: [title] made safe for any file system, with the format's extension. */
const fileName = (title: string, format: FileFormat) =>
  `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item'}.${format.extension}`;

export type ShareOutcome = 'shared' | 'cancelled' | 'downloaded';

/**
 * Hands [text] to the phone's share sheet as a file (to a chat, mail, drive, Files…). Where the
 * browser cannot share it, the file is downloaded instead, and the caller says where it went.
 */
export const shareFile = async (title: string, text: string, format: FileFormat = FITOS_FILE): Promise<ShareOutcome> => {
  const name = fileName(title, format);
  const file = typeof File === 'undefined' ? null : new File([text], name, { type: format.type });
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'; // the sheet was closed
    }
  }
  download(name, text, format.type);
  return 'downloaded';
};

/** Shares a file and, when it was downloaded instead, says where to find it. */
export const useShareFile = () => {
  const toast = useToast();
  return (title: string, text: string, format: FileFormat = FITOS_FILE) => shareFile(title, text, format).then((outcome) => {
    if (outcome === 'downloaded') toast(`Saved to Downloads as ${fileName(title, format)}`);
  });
};

interface Shared {
  readonly kind: TransferKind;
  readonly data: unknown;
  readonly title: string;
}

/** Hands a link to the plan to the share sheet, or to the clipboard where there is none. */
const useShareLink = () => {
  const toast = useToast();
  return async (kind: PlanKind, plan: TrainingPlan | DietPlan) => {
    const url = await planLink(window.location.origin, kind, plan).catch(() => null); // an old browser cannot compress
    if (!url) return toast('This plan is too big for a link. Use “Share as file” instead.');
    try {
      if (navigator.share) return await navigator.share({ title: plan.name, url });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return; // the sheet was closed
    }
    await navigator.clipboard.writeText(url).then(() => toast('Link copied. Paste it in a chat.'), () => toast('Could not copy the link. Use “Share as file” instead.'));
  };
};

/** How to share a plan, workout or day: "Send a link" for a plan, and "Share as file", which anyone can import. */
export const ShareSheet = ({ kind, data, title, onClose }: Shared & { onClose: () => void }) => {
  const share = useShareFile();
  const shareLink = useShareLink();
  const planKind = kind === 'training_plan' ? 'training' : kind === 'diet_plan' ? 'diet' : null;
  return (
    <Modal title={`Share “${title}”`} onClose={onClose}>
      <Tiles actions={[
        ...(planKind ? [{ label: 'Send a link', line: 'Opens the plan, ready to copy', icon: Icons.share, onSelect: () => { onClose(); void shareLink(planKind, data as TrainingPlan | DietPlan); } }] : []),
        { label: 'Share as file', line: 'A file any Tracker can import', icon: Icons.file, onSelect: () => { onClose(); void share(title, envelopeFile(kind, data)); } },
      ]} />
    </Modal>
  );
};

/** The share icon, opening a [ShareSheet]. */
export const ShareButton = (shared: Shared) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="icon-btn" aria-label="Share" onClick={() => setOpen(true)}>{Icons.share}</button>
      {open && <ShareSheet {...shared} onClose={() => setOpen(false)} />}
    </>
  );
};

/** Where to look at what a file brought in. */
const SCREEN_OF: Record<TransferKind | 'backup', string> = {
  training_plan: '/workouts', workout: '/workouts', diet_plan: '/food', food_log_day: '/tracker', backup: '/',
};

/**
 * Brings in the text of any file Tracker writes, recognised from its content: a shared item is
 * stored as a copy at once; a backup is first summarised and confirmed. [onDone] hears where to
 * look at the result, or null when nothing was imported.
 */
export const useFileImport = (onDone: (screen: string | null) => void = () => {}): [(text: string) => Promise<void>, ReactNode] => {
  const { store, repos } = useContainer();
  const toast = useToast();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [problems, setProblems] = useState<readonly string[] | null>(null);
  const [review, setReview] = useState<Extract<PlanPreparation, { status: 'ready' }> | null>(null);
  const importText = async (text: string) => {
    const contents = readFileContents(text);
    if (contents.kind === 'backup') return setBackup(contents.backup);
    if (contents.kind === 'unknown') {
      toast("That file can't be imported.");
      return onDone(null);
    }
    if (contents.envelope.kind === 'training_plan') {
      const prepared = await prepareTrainingPlan(contents.envelope.data, catalogLinker(repos.exercises));
      return prepared.status === 'invalid' ? setProblems(prepared.problems) : setReview(prepared);
    }
    const imported = await importEnvelope(store, contents.envelope, { linkExercise: catalogLinker(repos.exercises) });
    if (imported.status === 'invalid') return setProblems(imported.problems);
    const ignored = imported.ignored.length === 0 ? '' : ` (${imported.ignored.length} unknown ${imported.ignored.length === 1 ? 'field' : 'fields'} left out)`;
    toast(`Imported ${KIND_LABEL[imported.kind]} “${imported.title}”${ignored}`);
    onDone(SCREEN_OF[imported.kind]);
  };
  const dialog = (
    <>
      {backup && (
        <ConfirmDialog title="Import this backup?" confirmLabel="Import" danger={false}
          message={`It contains ${backupSummary(backup)}. Items with the same id are replaced; everything else on this device is kept.`}
          onClose={() => { setBackup(null); onDone(null); }}
          onConfirm={() => void restoreBackup(store, backup).then(() => { toast('Backup imported'); onDone(SCREEN_OF.backup); })} />
      )}
      {review && (
        <PlanReview initial={review.plan} ignored={review.ignored} onClose={() => { setReview(null); onDone(null); }}
          onConfirm={(plan) => void storeTrainingPlan(store, plan).then(() => {
            toast(`Imported ${KIND_LABEL.training_plan} “${plan.name}”`);
            setReview(null);
            onDone(SCREEN_OF.training_plan);
          })} />
      )}
      {problems && (
        <Modal title="Can't import this file" onClose={() => { setProblems(null); onDone(null); }}>
          <p className="muted">Nothing was imported. What needs fixing:</p>
          <ul className="small" role="alert" style={{ paddingLeft: 18 }}>{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
          <div className="actions">
            <button className="btn secondary" onClick={() => void navigator.clipboard?.writeText(fixPrompt(problems)).then(() => toast('Copied, worded for the AI that wrote it'), () => undefined)}>
              Copy for the AI
            </button>
            <button className="btn" onClick={() => { setProblems(null); onDone(null); }}>Close</button>
          </div>
        </Modal>
      )}
    </>
  );
  return [importText, dialog];
};

/** The "Import a file" action of a +: opens any file Tracker wrote, an item or a whole backup. */
export const useImportFileAction = (): [FabAction, ReactNode] => {
  const input = useRef<HTMLInputElement>(null);
  const [importText, dialog] = useFileImport();
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    await importText(await file.text());
    if (input.current) input.current.value = '';
  };
  return [
    { label: 'Import a file', short: 'Import', icon: Icons.file, onSelect: () => input.current?.click() },
    <>
      <input ref={input} type="file" accept=".txt,.json,text/plain,application/json" hidden aria-label="File to import" onChange={(e) => void onFile(e.target.files?.[0])} />
      {dialog}
    </>,
  ];
};

/**
 * Where the app opens when a file is shared to it from another app: imports the file the service
 * worker received, then goes to what it brought in.
 */
export const ImportShared = () => {
  const { sharedFiles } = useContainer();
  const navigate = useNavigate();
  const [state, setState] = useState<'reading' | 'empty' | 'importing'>('reading');
  const [importText, dialog] = useFileImport((screen) => navigate(screen ?? '/', { replace: true }));
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // React runs effects twice in development; the file is taken once
    started.current = true;
    void sharedFiles.take().then((file) => {
      if (!file) return setState('empty');
      setState('importing');
      return importText(file.text);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <PageHeader title="Import" />
      {state === 'empty' ? <Empty>No file to import. Share a Tracker file to the app, or use Import a file.</Empty> : <p className="muted" role="status">Importing…</p>}
      {dialog}
    </>
  );
};
