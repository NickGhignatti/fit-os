import { Children, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Nutrients } from '../domain/nutrition';
import { DEFAULT_REST } from '../domain/workout';
import { formatRest } from './format';
import { TimeWheel } from './TimeWheel';

/** How far down a sheet must be dragged before letting go closes it. */
const CLOSE_DRAG_PX = 70;

/** A dialog that slides up on phones. Closes on Escape, on a tap outside, and dragged down by its top. */
export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => {
  const titleId = useId();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dy, setDy] = useState(0);
  const release = () => { setDragFrom(null); setDy(0); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${dragFrom === null ? '' : 'dragging'}`} role="dialog" aria-modal="true" aria-labelledby={titleId} style={{ translate: dy ? `0 ${dy}px` : undefined }}>
        <div className="modal-grip" aria-hidden="true" onPointerCancel={release}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); setDragFrom(e.clientY); }}
          onPointerMove={(e) => dragFrom !== null && setDy(Math.max(0, e.clientY - dragFrom))}
          onPointerUp={() => { release(); if (dy >= CLOSE_DRAG_PX) onClose(); }} />
        <h2 id={titleId} className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  );
};

export const ConfirmDialog = ({
  title, message, confirmLabel = 'Delete', danger = true, onConfirm, onClose,
}: {
  title: string; message?: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) => (
  <Modal title={title} onClose={onClose}>
    {message && <p className="muted">{message}</p>}
    <div className="actions">
      <button className="btn secondary" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'danger' : ''}`} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>
    </div>
  </Modal>
);

/** Asks for a line of text (a name, a weight). Submit is disabled while [validate] says no. */
export const PromptDialog = ({
  title, label, initial = '', confirmLabel = 'Save', inputMode, hint, maxLength = 80, validate = (v) => v.trim() !== '', onSubmit, onClose,
}: {
  title: string; label: string; initial?: string; confirmLabel?: string; hint?: string; maxLength?: number;
  inputMode?: 'text' | 'decimal' | 'numeric'; validate?: (value: string) => boolean;
  onSubmit: (value: string) => void; onClose: () => void;
}) => {
  const [value, setValue] = useState(initial.slice(0, maxLength));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!validate(value)) return;
    onSubmit(value.trim());
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label className="stack">
          <span className="small muted">{label}</span>
          <input ref={ref} className="field" value={value} maxLength={maxLength} inputMode={inputMode} onChange={(e) => setValue(e.target.value)} />
        </label>
        {hint && <p className="small muted">{hint}</p>}
        <RoundActions label={confirmLabel} disabled={!validate(value)} onClose={onClose} />
      </form>
    </Modal>
  );
};

export interface MenuAction {
  readonly label: string;
  readonly onSelect: () => void;
  readonly danger?: boolean;
}

/** The ⋮ button, or any [icon] in its place: opens a list of actions. */
export const ActionMenu = ({ actions, label = 'More options', icon = '⋮', className = 'icon-btn' }: {
  actions: readonly MenuAction[]; label?: string; icon?: string; className?: string;
}) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} aria-label={label} onClick={() => setOpen(true)}>{icon}</button>
      {open && (
        <Modal title={label} onClose={() => setOpen(false)}>
          <div className="stack">
            {actions.map((a) => (
              <button key={a.label} className={`menu-item ${a.danger ? 'danger-text' : ''}`} onClick={() => { setOpen(false); a.onSelect(); }}>
                {a.label}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
};

const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Line icons for the round button and its actions. */
export const Icons = {
  plus: <Glyph d="M12 5v14M5 12h14" />,
  grid: <Glyph d="M5 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5zM15 3.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5zM5 13.5h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5zM17 13.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />,
  search: <Glyph d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />,
  scan: <Glyph d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M8 8v8M12 8v8M16 8v8" />,
  camera: <Glyph d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />,
  gallery: <Glyph d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l5-5 4 4 3-3 4 4M15.5 8.5h.01" />,
  weight: <Glyph d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 10a4 4 0 0 1 8 0zM12 10l1.5-2.5" />,
  receive: <Glyph d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM12 6v7M9.5 10.5 12 13l2.5-2.5M11 18h2" />,
  download: <Glyph d="M12 3v12M7 10l5 5 5-5M5 21h14" />,
  share: <Glyph d="M18 2.5a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM6 9.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM18 16.1a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM8.4 10.7l7.2-4.1M8.4 13.3l7.2 4.1" />,
  file: <Glyph d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 18v-6M9.5 14.5 12 12l2.5 2.5" />,
  list: <Glyph d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  /** The saved workouts or diets. */
  clipboard: <Glyph d="M8.5 4H6.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8.5 2.5h7v3.5h-7zM8.5 11h7M8.5 15.5h4.5" />,
  library: <Glyph d="M12 6.5c-2-1.5-5-2-9-2v13.5c4 0 7 .5 9 2 2-1.5 5-2 9-2V4.5c-4 0-7 .5-9 2zM12 6.5V20" />,
  trend: <Glyph d="M3 17.5l6-6 4 4L21 7.5M15.5 7.5H21V13" />,
  createWorkout: <Glyph d="M5.5 10.5v9M2.5 13v4M14.5 10.5v9M17.5 13v4M5.5 15h9M19 2.5v6M16 5.5h6" />,
  createDiet: <Glyph d="M4 4v5a3.5 3.5 0 0 0 7 0V4M7.5 4v17M18 7v6M15 10h6" />,
  person: <Glyph d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM4 21a8 8 0 0 1 16 0" />,
  community: <Glyph d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6" />,
  device: <Glyph d="M7 2h8a2 2 0 0 1 2 2v6M11 22H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M10 18h1M18 14v8M14 18h8" />,
  signOut: <Glyph d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" />,
  megaphone: <Glyph d="M3 10v4h3l8 4V6L6 10H3zM18 8.5a5 5 0 0 1 0 7M7 14l1.5 6h2.5l-1-4.5" />,
  /** Sparkles: things made with an AI. */
  ai: <Glyph d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM18.5 14.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" />,
  meal: <Glyph d="M7 2v8a3 3 0 0 0 3 3v9M7 2v6M4 2v6a3 3 0 0 0 3 3M17 2c-2 2-3 5-3 8s1 4 3 4v8" />,
  workout: <Glyph d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12" />,
  calendar: <Glyph d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />,
  flame: <Glyph d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 1-3 0-6 2-10z" />,
  chevron: <Glyph d="M6 9l6 6 6-6" />,
  expand: <Glyph d="M14 4h6v6M10 20H4v-6M20 4l-6 6M4 20l6-6" />,
  shrink: <Glyph d="M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6" />,
  filter: <Glyph d="M4 6h16M7 12h10M10 18h4" />,
  close: <Glyph d="M6 6l12 12M18 6L6 18" />,
  pencil: <Glyph d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" />,
  help: <Glyph d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.5h.01" />,
  settings: <Glyph d="M10.6 2.3L13.4 2.3L13.7 5.0A7.2 7.2 0 0 1 15.7 5.8L17.9 4.2L19.8 6.1L18.2 8.3A7.2 7.2 0 0 1 19.0 10.3L21.7 10.6L21.7 13.4L19.0 13.7A7.2 7.2 0 0 1 18.2 15.7L19.8 17.9L17.9 19.8L15.7 18.2A7.2 7.2 0 0 1 13.7 19.0L13.4 21.7L10.6 21.7L10.3 19.0A7.2 7.2 0 0 1 8.3 18.2L6.1 19.8L4.2 17.9L5.8 15.7A7.2 7.2 0 0 1 5.0 13.7L2.3 13.4L2.3 10.6L5.0 10.3A7.2 7.2 0 0 1 5.8 8.3L4.2 6.1L6.1 4.2L8.3 5.8A7.2 7.2 0 0 1 10.3 5.0zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />,
  move: <Glyph d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />,
  drop: <Glyph d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" />,
  trash: <Glyph d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  check: <Glyph d="M5 12.5l4.5 4.5L19 7.5" />,
  sync: <Glyph d="M4 11a8 8 0 0 1 14-4.3L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.3L4 15M4 20v-5h5" />,
  pause: <Glyph d="M9 5v14M15 5v14" />,
  height: <Glyph d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" />,
  stopwatch: <Glyph d="M12 6a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM12 10v4l2.5 1.5M10 2.5h4" />,
  place: <Glyph d="M12 21.5c-4.5-5-6.5-8.300-6.500-11.500a6.500 6.500 0 0 1 13 0c0 3.200-2 6.500-6.500 11.500zM12 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z" />,
  reset: <Glyph d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />,
  record: <Glyph d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4" />,
};

export interface FabAction {
  /** The accessible name; also the caption under the icon unless [short] is given. */
  readonly label: string;
  readonly short?: string;
  readonly icon: ReactNode;
  readonly onSelect: () => void;
  readonly disabled?: boolean;
}

/** Actions as boxes, two to a row, each with its icon in a circle; when they are odd the first one is as wide as two. */
export const Tiles = ({ actions, onPick }: { actions: readonly (FabAction & { readonly line?: string })[]; /** Runs before the action picked. */ onPick?: () => void }) => (
  <div className="tiles">
    {actions.map((a) => (
      <button key={a.label} type="button" className="tile" aria-label={a.label} disabled={a.disabled} onClick={() => { onPick?.(); a.onSelect(); }}>
        <span className="tile-icon" aria-hidden="true">{a.icon}</span>
        <span><span className="title">{a.label}</span>{a.line && <span className="tile-line">{a.line}</span>}</span>
      </button>
    ))}
  </div>
);

/**
 * The round button in the bottom-right corner of a screen: a + for one action, a grid for several. They
 * always fan out around it on a quarter circle, from straight up to straight left, over a frosted
 * backdrop; a lone action sits halfway, up and to the left.
 */
export const Fab = ({ label, actions }: { label: string; actions: readonly FabAction[] }) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  // Wide enough that neighbours on the arc sit 100px apart, so icons and captions never touch.
  const step = Math.PI / 2 / Math.max(actions.length - 1, 1);
  const radius = Math.max(110, Math.round(100 / (2 * Math.sin(step / 2))));
  return (
    <>
      <div className="fab-space" />
      {open && <div className="fab-scrim" onClick={() => setOpen(false)} />}
      <div className={`fab-dial ${open ? 'open' : ''}`}>
        {open && (
          <div role="group" aria-label={label}>
            {actions.map((a, i) => {
              const angle = actions.length === 1 ? 1.25 * Math.PI : 1.5 * Math.PI - i * step;
              const at = { '--x': `${Math.round(radius * Math.cos(angle))}px`, '--y': `${Math.round(radius * Math.sin(angle))}px`, '--i': i };
              return (
                <button key={a.label} className="fab-item" aria-label={a.label} disabled={a.disabled} style={at as CSSProperties}
                  onClick={() => { setOpen(false); a.onSelect(); }}>
                  {a.icon}
                  <span className="fab-caption" aria-hidden="true">{a.short ?? a.label}</span>
                </button>
              );
            })}
          </div>
        )}
        <button className="fab" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open || actions.length === 1 ? Icons.plus : Icons.grid /* styles.css turns the open + into an X */}
        </button>
      </div>
    </>
  );
};

/**
 * Cards side by side, swiped through one at a time, with their [titles] as tabs above. [index] is
 * the card in view: a swipe reports it through [onIndex], and a new [index] from outside (a tap on
 * a tab, a card just added) scrolls there.
 */
export const Carousel = ({ label, titles, index, onIndex, children }: {
  label: string; titles: readonly string[]; index: number; onIndex: (index: number) => void; children: ReactNode;
}) => {
  const track = useRef<HTMLDivElement>(null);
  const shown = useRef(index); // the card the track is on
  const heading = useRef<number | null>(null); // the card a slide is going to; cards passed on the way don't count
  const offsetOf = (i: number) => (track.current?.children[i] as HTMLElement | undefined)?.offsetLeft ?? 0;
  const left = (i: number) => offsetOf(i) - offsetOf(0);

  // Open on the card in view without sliding there; later changes slide.
  useLayoutEffect(() => {
    if (track.current) track.current.scrollLeft = left(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (index === shown.current) return;
    shown.current = index;
    heading.current = index;
    track.current?.scrollTo?.({ left: left(index), behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  const onScroll = () => {
    const t = track.current;
    const step = left(1);
    if (!t || step <= 0) return;
    const i = Math.min(Math.max(Math.round(t.scrollLeft / step), 0), titles.length - 1);
    if (heading.current !== null) {
      if (i === heading.current) heading.current = null;
      return;
    }
    if (i === shown.current) return;
    shown.current = i;
    onIndex(i);
  };

  return (
    <div className="carousel">
      <div className="carousel-tabs" role="tablist" aria-label={label}>
        {titles.map((t, i) => (
          <button key={`${t}-${i}`} role="tab" aria-selected={i === index} className={i === index ? 'on' : ''} onClick={() => onIndex(i)}>{t}</button>
        ))}
      </div>
      <div className="carousel-track" ref={track} onScroll={onScroll}>
        {Children.map(children, (child) => <div className="carousel-slide">{child}</div>)}
      </div>
    </div>
  );
};

export const PlayIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor" /></svg>
);

const BackIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * A large title with an optional small line above it. Detail screens get a bar on top with the
 * back button on the left and their [actions] on the right; top-level screens put [actions]
 * beside the title.
 */
export const PageHeader = ({
  title, subtitle, back = false, actions,
}: { title: string; subtitle?: string; back?: boolean; actions?: ReactNode }) => {
  const navigate = useNavigate();
  return (
    <header className="page-header">
      {back && (
        <div className="page-nav">
          <button className="icon-btn nav-btn" aria-label="Back" onClick={() => navigate(-1)}><BackIcon /></button>
          {actions && <div className="page-actions">{actions}</div>}
        </div>
      )}
      <div className="page-title">
        <div className="grow">
          {subtitle && <p className="eyebrow">{subtitle}</p>}
          <h1>{title}</h1>
        </div>
        {!back && actions && <div className="page-actions">{actions}</div>}
      </div>
    </header>
  );
};

export const Segmented = <T extends string>({
  options, value, onChange, label,
}: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) => (
  <div className="seg" role="radiogroup" aria-label={label}>
    {options.map((o) => (
      <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
        {o.label}
      </button>
    ))}
  </div>
);

const MACRO_DOTS = [
  { key: 'protein', label: 'P', color: 'var(--protein)' },
  { key: 'carbs', label: 'C', color: 'var(--carbs)' },
  { key: 'fat', label: 'F', color: 'var(--fat)' },
] as const;

export const MacroLine = ({ n }: { n: Nutrients }) => (
  <div className="meal-macros small muted">
    {MACRO_DOTS.map((m) => <span key={m.key}><i style={{ background: m.color }} />{m.label} {Math.round(n[m.key])} g</span>)}
  </div>
);

/** A value at a moment of a [LineChart]; [title] is what a pointer resting on it says. */
export interface ChartPoint { readonly id: string; readonly date: string; readonly value: number; readonly title: string }

/** A value over time as a line, [points] oldest first; nothing until there are two of them. */
export const LineChart = ({ label, points, height }: { label: string; points: readonly ChartPoint[]; height: number }) => {
  if (points.length < 2) return null;
  const [w, pad] = [320, 10];
  const values = points.map((p) => p.value);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const [t0, t1] = [Date.parse(points[0]!.date), Date.parse(points.at(-1)!.date)];
  const x = (p: ChartPoint) => pad + (t1 === t0 ? 0.5 : (Date.parse(p.date) - t0) / (t1 - t0)) * (w - 2 * pad);
  const y = (p: ChartPoint) => height - pad - (hi === lo ? 0.5 : (p.value - lo) / (hi - lo)) * (height - 2 * pad);
  return (
    <svg className="chart" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <polyline points={points.map((p) => `${x(p).toFixed(1)},${y(p).toFixed(1)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {points.map((p) => <circle key={p.id} cx={x(p)} cy={y(p)} r="3.5" fill="var(--accent)"><title>{p.title}</title></circle>)}
    </svg>
  );
};

export const ProgressBar = ({ value, max, label, color }: { value: number; max: number; label: string; color?: string }) => (
  <div className="progress" role="progressbar" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemax={Math.round(max)}>
    <span style={{ width: `${max > 0 ? Math.min(100, (value / max) * 100) : 0}%`, ...(color ? { background: color } : {}) }} />
  </div>
);

/** A round meter with the percentage in its middle; a dash when there is nothing to count. */
export const ProgressRing = ({ value, max }: { value: number; max: number }) => {
  const r = 28;
  const length = 2 * Math.PI * r;
  const ratio = max > 0 ? Math.min(value / max, 1) : 0;
  return (
    <svg className="ring" viewBox="0 0 72 72" aria-hidden="true">
      <circle className="ring-track" cx="36" cy="36" r={r} />
      {ratio > 0 && (
        <circle className="ring-fill" cx="36" cy="36" r={r} transform="rotate(-90 36 36)"
          strokeDasharray={length} strokeDashoffset={length * (1 - ratio)} />
      )}
      <text x="36" y="36" textAnchor="middle" dominantBaseline="central">{max > 0 ? `${Math.round(ratio * 100)}%` : '–'}</text>
    </svg>
  );
};

const ENERGY_MACROS = [
  { key: 'protein', label: 'Protein', color: 'var(--protein)' },
  { key: 'carbs', label: 'Carbs', color: 'var(--carbs)' },
  { key: 'fat', label: 'Fat', color: 'var(--fat)' },
] as const;

/**
 * A day's energy as one big ring: what is left of [goal] in the middle and the macros beside it,
 * each against [macroGoals] when there are some. Without a goal the ring stays empty and the
 * middle shows what was eaten; [children] then goes in the footer, to say how to get one.
 */
export const EnergyCard = ({ label, eaten, goal, goalLabel = 'goal', macroGoals, action, children }: {
  label: string; eaten: Nutrients; goal: number | undefined; goalLabel?: string; macroGoals?: Nutrients;
  action?: ReactNode; children?: ReactNode;
}) => {
  const r = 54;
  const length = 2 * Math.PI * r;
  const ratio = goal !== undefined && goal > 0 ? Math.min(eaten.kcal / goal, 1) : 0;
  const left = goal !== undefined ? Math.round(goal - eaten.kcal) : 0;
  const over = goal !== undefined && left < 0;
  return (
    <section className="card energy" aria-label={label}>
      <div className="energy-body">
        <div className="energy-ring" role="progressbar" aria-label="Energy consumed"
          aria-valuenow={Math.round(eaten.kcal)} aria-valuemax={goal !== undefined ? Math.round(goal) : undefined}>
          <svg viewBox="0 0 128 128" aria-hidden="true">
            <circle className="energy-track" cx="64" cy="64" r={r} />
            {ratio > 0 && (
              <circle className={`energy-fill ${over ? 'over' : ''}`} cx="64" cy="64" r={r} transform="rotate(-90 64 64)"
                strokeDasharray={length} strokeDashoffset={length * (1 - ratio)} />
            )}
          </svg>
          <div className="energy-center">
            <span className="energy-number">{goal !== undefined ? Math.abs(left) : Math.round(eaten.kcal)}</span>{' '}
            <span className="energy-unit">{goal !== undefined ? (over ? 'kcal over' : 'kcal left') : 'kcal eaten'}</span>
          </div>
        </div>
        <div className="energy-macros">
          {ENERGY_MACROS.map((m) => (
            <div key={m.key} className="macro">
              <div className="row between">
                <span className="macro-label"><i style={{ background: m.color }} />{m.label}</span>
                <span className="macro-value">
                  {Math.round(eaten[m.key])}{macroGoals && <span className="muted"> / {Math.round(macroGoals[m.key])}</span>} g
                </span>
              </div>
              {macroGoals && <ProgressBar value={eaten[m.key]} max={macroGoals[m.key]} label={`${m.label} eaten`} color={m.color} />}
            </div>
          ))}
        </div>
      </div>
      <div className="energy-foot small muted">
        {goal !== undefined ? <><span>{Math.round(eaten.kcal)} eaten</span><span className="grow">of {Math.round(goal)} {goalLabel}</span></> : <span className="grow">{children}</span>}
        {action}
      </div>
    </section>
  );
};

/** The two round buttons that end a form: on the left cancel, or delete when there is something to delete; on the right [label]. */
export const RoundActions = ({ label, disabled, onDelete, deleteLabel = 'Delete', onClose }: {
  label: string; disabled?: boolean; onDelete?: () => void; deleteLabel?: string; onClose: () => void;
}) => (
  <div className="row between">
    {onDelete
      ? <button type="button" className="round-btn no" aria-label={deleteLabel} onClick={onDelete}>{Icons.trash}</button>
      : <button type="button" className="round-btn no" aria-label="Cancel" onClick={onClose}>{Icons.close}</button>}
    <button type="submit" className="round-btn yes" aria-label={label} disabled={disabled}>{Icons.check}</button>
  </div>
);

export const Loading = () => <p className="muted" role="status">Loading…</p>;

export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

export const useDebounced = <T,>(value: T, ms = 200): T => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
};

/** How far a row must travel sideways before letting go completes it. */
const SWIPE_DONE_PX = 96;

/**
 * A row that is swiped away, either way, to complete it: past [SWIPE_DONE_PX] it slides off and
 * [onComplete] runs; short of that it springs back. Up-and-down drags still scroll the page, and
 * a swipe never counts as a tap on what is inside.
 */
export const SwipeToComplete = ({ label, under = 'Done', onComplete, children }: {
  label: string; under?: string; onComplete: () => void; children: ReactNode;
}) => {
  const [dx, setDx] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const sideways = useRef(false);
  const dragged = useRef(false);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY };
    sideways.current = false;
    dragged.current = false;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const mx = e.clientX - start.current.x;
    const my = e.clientY - start.current.y;
    if (!sideways.current) {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { start.current = null; return; } // a scroll
      if (Math.abs(mx) < 10) return;
      sideways.current = true;
      dragged.current = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setDx(mx);
  };
  const up = () => {
    if (sideways.current && Math.abs(dx) >= SWIPE_DONE_PX) {
      setLeaving(true);
      setDx(Math.sign(dx) * window.innerWidth);
      // The row may stay (a done set shown again, the completed list): bring it back, as it now is.
      setTimeout(() => { onComplete(); setLeaving(false); setDx(0); }, 180);
    } else {
      setDx(0);
    }
    start.current = null;
    sideways.current = false;
  };
  const ready = Math.abs(dx) >= SWIPE_DONE_PX && !leaving;
  return (
    <div className={`swipe ${dx !== 0 ? 'moving' : ''} ${ready ? 'ready' : ''}`} aria-label={label} role="group">
      <div className={`swipe-under ${dx < 0 ? 'right' : ''}`} aria-hidden="true">{under === 'Done' ? Icons.check : Icons.reset}<span>{under}</span></div>
      <div className={`swipe-body ${leaving || dx === 0 ? 'settle' : ''}`} style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); dragged.current = false; } }}>
        {children}
      </div>
    </div>
  );
};

const REST_CHOICES = [0, 30, 45, 60, 90, 120, 180, 240, 300];

/** The rest times to choose from; a time set elsewhere (say, an imported plan) joins them. */
export const restChoices = (value: number | null): number[] =>
  [...new Set(value === null ? REST_CHOICES : [...REST_CHOICES, value])].sort((a, b) => a - b);

/** A rest time on wheels, with a button for no rest; [value] is null when none is picked. */
export const RestWheel = ({ label, value, onChange }: { label: string; value: number | null; onChange: (seconds: number) => void }) => {
  // The time to go back to when Off is tapped again.
  const lastOn = useRef(value || DEFAULT_REST);
  if (value) lastOn.current = value;
  return (
    <div className="rest-wheel">
      <div className="title" aria-hidden="true">{label}</div>
      <div className="rest-wheel-row">
        <button type="button" className={`off-btn ${value === 0 ? 'on' : ''}`} aria-label={`${label}: off`} aria-pressed={value === 0}
          onClick={() => onChange(value === 0 ? lastOn.current : 0)}>Off</button>
        <TimeWheel label={label} value={value ?? DEFAULT_REST} step={5} onChange={onChange} />
      </div>
    </div>
  );
};

/** The same on one line, opened by a tap. [value] is null when none is picked (say, exercises that differ). */
export const RestPicker = ({ label, value, onChange }: { label: string; value: number | null; onChange: (seconds: number) => void }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="stack">
      <button type="button" className={`more-toggle ${open ? 'open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow">{label}</span><span className="small">{value === null ? 'Mixed' : formatRest(value)}</span>{Icons.chevron}
      </button>
      {open && <RestWheel label={label} value={value} onChange={onChange} />}
    </div>
  );
};
