import { useState, type ReactNode } from 'react';
import { useContainer } from '../app/hooks';
import { exportBackup } from '../data/backup';
import { AccountSection } from './Account';
import { today } from './format';
import { Icons, PageHeader, type FabAction } from './kit';
import { LegalLinks } from './Legal';
import { readSharing, writeSharing, type Shared } from './sharing';
import { useImportFileAction, useReceiveAction, useShareFile } from './Transfer';

const DataSection = () => {
  const { store } = useContainer();
  const share = useShareFile();
  const [importFile, importing] = useImportFileAction();
  const [receive, receiving] = useReceiveAction();
  const tools: FabAction[] = [
    { label: 'Export backup', icon: Icons.download, onSelect: () => void exportBackup(store).then((b) => share(`Tracker backup ${today()}`, JSON.stringify(b))) },
    importFile,
    receive,
  ];

  return (
    <>
      <h2>Your data</h2>
      <section className="card">
        <p className="muted">
          Everything is stored on this device only. Export a backup now and then, in case the browser clears its storage. On
          another phone, import the file, or share it to Tracker, to bring everything there.
        </p>
        <div className="tools">
          {tools.map((t) => (
            <button key={t.label} className="tool" aria-label={t.label} title={t.label} disabled={t.disabled} onClick={t.onSelect}>{t.icon}</button>
          ))}
        </div>
      </section>
      {importing}
      {receiving}
    </>
  );
};

const SharingSwitch = ({ what, label, children }: { what: Shared; label: string; children: ReactNode }) => {
  const [sharing, setSharing] = useState(() => readSharing(what));
  return (
    <div className="stack">
      <label className="row">
        <span className="grow">{label}</span>
        <input type="checkbox" className="switch" checked={sharing === 'yes'} onChange={(e) => {
          const choice = e.target.checked ? 'yes' : 'no';
          writeSharing(what, choice);
          setSharing(choice);
        }} />
      </label>
      <p className="small muted">{children}</p>
    </div>
  );
};

/** What the person agrees to send, one switch each. Hidden when there is nowhere to send it. */
const SharingSection = () => {
  const { photoContributions, exerciseContributions } = useContainer();
  if (!photoContributions && !exerciseContributions) return null;
  return (
    <>
      <h2>Help improve the app</h2>
      <section className="card stack">
        {photoContributions && (
          <SharingSwitch what="meal-photos" label="Share photos of logged meals to improve recognition">
            A small copy of each photo you log, with the foods you confirmed, and no name, account or location. Turning this
            off stops new photos; ones already sent cannot be told apart from anyone else's, so they stay.
          </SharingSwitch>
        )}
        {exerciseContributions && (
          <SharingSwitch what="exercises" label="Share exercises you add to grow the catalogue">
            The name, muscles and equipment of each new exercise you add, without your notes, name or account. We check them,
            and may add them to the catalogue everyone sees. Turning this off stops new ones; ones already sent stay.
          </SharingSwitch>
        )}
      </section>
    </>
  );
};

/** What is about the app rather than about you; opened by the gear on Profile. */
export const SettingsScreen = () => (
  <>
    <PageHeader back title="Settings" />
    <AccountSection />
    <DataSection />
    <SharingSection />
    <p className="small muted" style={{ marginTop: 24 }}><LegalLinks />.</p>
    <p className="small muted">
      Basic foods: CREA, Tabelle di composizione degli alimenti. Packaged products: Open Food Facts (ODbL). Exercises and photos: free-exercise-db (public domain).
    </p>
  </>
);
