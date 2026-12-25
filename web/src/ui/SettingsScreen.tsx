import { useState, type ReactNode } from 'react';
import { useContainer } from '../app/hooks';
import { exportBackup } from '../data/backup';
import { LANGUAGES, language, setLanguage, t, type Language } from '../i18n';
import { AccountSection } from './Account';
import { today } from './format';
import { Icons, PageHeader, Segmented, Tiles, type FabAction } from './kit';
import { LegalLinks } from './Legal';
import { ReportProblem } from './ReportProblem';
import { readSharing, writeSharing, type Shared } from './sharing';
import { useImportFileAction, useShareFile } from './Transfer';

const DataSection = () => {
  const { store } = useContainer();
  const share = useShareFile();
  const [importFile, importing] = useImportFileAction();
  const tools: FabAction[] = [
    { label: t('settings.exportBackup'), icon: Icons.download, onSelect: () => void exportBackup(store).then((b) => share(t('settings.backupTitle', { date: today() }), JSON.stringify(b))) },
    importFile,
  ];

  return (
    <>
      <h2>{t('settings.yourData')}</h2>
      <section className="card">
        <p className="muted">{t('settings.dataStored')}</p>
        <Tiles actions={tools} />
      </section>
      {importing}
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
      <h2>{t('settings.helpImprove')}</h2>
      <section className="card stack">
        {photoContributions && (
          <SharingSwitch what="meal-photos" label={t('settings.sharePhotos')}>
            {t('settings.sharePhotosAbout')}
          </SharingSwitch>
        )}
        {exerciseContributions && (
          <SharingSwitch what="exercises" label={t('settings.shareExercises')}>
            {t('settings.shareExercisesAbout')}
          </SharingSwitch>
        )}
      </section>
    </>
  );
};

const LanguageSection = () => (
  <>
    <h2>{t('settings.language')}</h2>
    <Segmented label={t('settings.language')} value={language()} onChange={setLanguage}
      options={(Object.keys(LANGUAGES) as Language[]).map((value) => ({ value, label: LANGUAGES[value] }))} />
  </>
);

/** What is about the app rather than about you; opened by the gear on Profile. */
export const SettingsScreen = () => (
  <>
    <PageHeader back title={t('settings.title')} />
    <AccountSection />
    <LanguageSection />
    <DataSection />
    <SharingSection />
    <div style={{ marginTop: 24 }}><ReportProblem /></div>
    <p className="small muted" style={{ marginTop: 24 }}><LegalLinks />.</p>
    <p className="small muted">
      {t('settings.sources')}
    </p>
  </>
);
