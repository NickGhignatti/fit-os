import { useState } from 'react';
import { CHANGELOG } from '../app/changelog';
import { MAX_DESCRIPTION, problemDetails, reportLink, reportText } from '../app/problems';
import { t } from '../i18n';
import { useToast } from './hooks';
import { Modal } from './kit';

const ReportDialog = ({ onClose }: { onClose: () => void }) => {
  const toast = useToast();
  const [description, setDescription] = useState('');
  // shortcut: names the latest announced change, not the exact build; add a build id if reports get ambiguous.
  const [details] = useState(() => problemDetails(CHANGELOG[0]?.id.slice(0, 7) ?? 'unknown'));
  return (
    <Modal title={t('report.title')} onClose={onClose}>
      <div className="stack">
        <label className="stack"><span className="small muted">{t('report.what')}</span>
          <textarea className="field" rows={4} maxLength={MAX_DESCRIPTION} value={description} placeholder={t('report.example')}
            onChange={(e) => setDescription(e.target.value)} /></label>
        <p className="small muted">{t('report.details')}</p>
        <pre className="small report-details">{details}</pre>
        <p className="small muted">{t('report.public')}</p>
        <div className="actions">
          <button className="btn secondary" onClick={() => void navigator.clipboard.writeText(reportText(description, details))
            .then(() => toast(t('report.copied')), () => toast(t('report.copyFailed')))}>{t('report.copy')}</button>
          <a className="btn" style={{ textDecoration: 'none' }} href={reportLink(description, details)} target="_blank" rel="noreferrer">{t('report.open')}</a>
        </div>
      </div>
    </Modal>
  );
};

/** Opens the report: what happened in the person's words, and the technical details they see before sending. */
export const ReportProblem = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn secondary" onClick={() => setOpen(true)}>{t('report.title')}</button>
      {open && <ReportDialog onClose={() => setOpen(false)} />}
    </>
  );
};
