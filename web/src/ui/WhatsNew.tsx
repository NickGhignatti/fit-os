import { useState } from 'react';
import { CHANGELOG } from '../app/changelog';
import { emojiOf, hasUnseen, headlineOf, type ChangelogEntry } from '../domain/changelog';
import { language, t } from '../i18n';
import { Icons, Modal } from './kit';

const SEEN_KEY = 'fit-os.changelog-seen';

// Browser storage can be missing or refuse (private windows): then everything simply counts as unseen.
const readSeen = (): string | null => {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
};
const writeSeen = (id: string) => {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // not remembered, so the dot shows again next time
  }
};

const dateText = (iso: string): string =>
  new Date(iso).toLocaleDateString(language(), { day: 'numeric', month: 'long', year: 'numeric' });

/** The description in paragraphs, with the names of buttons and pages (written in quotes) in bold. */
const ReleaseBody = ({ body }: { body: string }) => (
  <div className="release-body">
    {body.split(/\n{2,}/).map((paragraph, i) => (
      // Commit messages are wrapped by hand: only a list keeps its line breaks.
      <p key={i}>{paragraph.replace(/\n(?![-*] )/g, ' ').split(/"([^"]+)"/).map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part))}</p>
    ))}
  </div>
);

/**
 * A megaphone for the header: it lists what changed, day by day, one line each that opens to say
 * more, and wears a dot while the newest has not been read. Nothing shows when there is nothing to
 * announce.
 */
export const WhatsNew = ({ entries = CHANGELOG }: { entries?: readonly ChangelogEntry[] }) => {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(readSeen);
  const [unread, setUnread] = useState(0);
  const [newest] = entries;
  if (!newest) return null;
  const unseen = hasUnseen(entries, seen);
  const days = [...new Set(entries.map((e) => dateText(e.date)))];
  const show = () => {
    setOpen(true);
    // On a first visit nothing is known to be old, so only the newest is marked.
    setUnread(seen === null ? 1 : Math.max(entries.findIndex((e) => e.id === seen), 0));
    setSeen(newest.id);
    writeSeen(newest.id);
  };
  return (
    <>
      <button className="icon-btn whats-new" aria-label={unseen ? t('whatsNew.titleUnread') : t('whatsNew.title')} onClick={show}>
        {Icons.megaphone}
        {unseen && <span className="whats-new-dot" aria-hidden="true" />}
      </button>
      {open && (
        <Modal title={t('whatsNew.title')} onClose={() => setOpen(false)}>
          {days.map((day) => (
            <section key={day} className="release-day" aria-label={day}>
              <h3 className="eyebrow">{day}</h3>
              {entries.map((entry, i) => dateText(entry.date) === day && (
                <details key={entry.id} className="release" open={i === 0}>
                  <summary>
                    <span className="release-icon" aria-hidden="true">{emojiOf(entry)}</span>
                    <span className="grow title">{headlineOf(entry)}</span>
                    {i < unread && <span className="badge">{t('whatsNew.new')}</span>}
                  </summary>
                  <ReleaseBody body={entry.body} />
                </details>
              ))}
            </section>
          ))}
        </Modal>
      )}
    </>
  );
};
