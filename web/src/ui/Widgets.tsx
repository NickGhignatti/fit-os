import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { WidgetSize, WidgetSlot } from '../domain/profile';
import { t } from '../i18n';
import { Icons, Modal } from './kit';

export const WIDGET_GROUPS = ['Training', 'Food', 'Body'] as const;

/** A kind of widget a board can hold. [render] returns null when it has nothing to show right now. */
export interface WidgetKind {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Where "Add a widget" lists it. */
  readonly group: (typeof WIDGET_GROUPS)[number];
  /** The sizes it comes in; the first is the one it gets when added. */
  readonly sizes: readonly WidgetSize[];
  readonly render: (size: WidgetSize) => ReactNode;
}

/** A widget's card, with its name small at the top and something beside it. */
export const WidgetCard = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="card widget-card" aria-label={title}>
    <div className="row between"><span className="metric-label">{title}</span>{aside}</div>
    {children}
  </section>
);

/** One big number and what it means. */
export const NumberWidget = ({ title, aside, value, caption }: { title: string; aside?: ReactNode; value: string; caption: string }) => (
  <WidgetCard title={title} aside={aside}>
    <span className="widget-number">{value}</span>
    <span className="small muted">{caption}</span>
  </WidgetCard>
);

/** Small bars side by side, the one marked [now] in full colour. */
export const MiniBars = ({ label, bars }: { label: string; bars: readonly { readonly key: string; readonly value: number; readonly text: string; readonly now: boolean }[] }) => {
  const most = Math.max(...bars.map((b) => b.value));
  return (
    <div className="mini-bars" role="img" aria-label={label}>
      {bars.map((b) => (
        <span key={b.key} className={b.now ? 'now' : ''}><span className="mini-bar"><i style={{ height: `${most > 0 ? (b.value / most) * 100 : 0}%` }} /></span>{b.text}</span>
      ))}
    </div>
  );
};

const HOLD_MS = 500;
/** How close to the top or bottom of the screen a dragged widget scrolls the page, past the bars there. */
const SCROLL_EDGE_PX = 120;

/** The board with the widget [id] taken out and put back at [index]. */
const moved = (slots: readonly WidgetSlot[], id: string, index: number): WidgetSlot[] => {
  const slot = slots.find((s) => s.id === id)!;
  const rest = slots.filter((s) => s !== slot);
  return [...rest.slice(0, index), slot, ...rest.slice(index)];
};

/**
 * Widgets in two columns, filling from the top: a half-width one moves up into any gap, so there
 * are never holes. Holding any widget (or "Edit widgets") starts editing, as on a phone's home
 * screen: widgets wiggle, a red button removes one, another switches its width, the handle in the
 * middle drags it elsewhere (or the arrow keys do), and "Add widget" opens the ones not on the board.
 */
export const WidgetBoard = ({ label, kinds, slots, onChange }: {
  label: string; kinds: readonly WidgetKind[]; slots: readonly WidgetSlot[]; onChange: (slots: WidgetSlot[]) => void;
}) => {
  const [editing, setEditingState] = useState(false);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const board = useRef<HTMLElement>(null);
  // While editing, the board follows its own copy, so quick taps build on each other instead of
  // on a layout that is still being saved.
  const [draft, setDraft] = useState<WidgetSlot[] | null>(null);
  const setEditing = (on: boolean) => { setEditingState(on); if (!on) setDraft(null); };
  const change = (next: WidgetSlot[]) => { setDraft(next); onChange(next); };
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const held = useRef(false); // the hold that started editing must not also count as a tap
  const byId = new Map(kinds.map((k) => [k.id, k]));
  const shown = (draft ?? slots).filter((s) => byId.has(s.id));
  const missing = kinds.filter((k) => !shown.some((s) => s.id === k.id));

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setEditing(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editing]);

  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const down = (e: PointerEvent) => {
    if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const timer = window.setTimeout(() => {
      press.current = null;
      held.current = true;
      navigator.vibrate?.(15);
      setEditing(true);
    }, HOLD_MS);
    press.current = { timer, x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent) => {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancel();
  };
  // Followed on the document: moving a widget in the page would end the pointer events it gets itself.
  const latest = useRef({ shown, change });
  latest.current = { shown, change };
  useEffect(() => {
    if (!dragging) return;
    let over: string | null = null;
    const onMove = (e: globalThis.PointerEvent) => {
      const by = e.clientY < SCROLL_EDGE_PX ? -12 : e.clientY > window.innerHeight - SCROLL_EDGE_PX ? 12 : 0;
      if (by !== 0) board.current?.closest('.screen')?.scrollBy?.(0, by);
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-widget]')?.dataset.widget;
      // A widget just passed can still lie under the finger: it counts again only once left.
      if (!target || target === over) return;
      over = target === dragging ? null : target;
      if (over) setDraft(moved(latest.current.shown, dragging, latest.current.shown.findIndex((s) => s.id === over)));
    };
    const onUp = () => { latest.current.change(latest.current.shown); setDragging(null); };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
    };
  }, [dragging]);
  const moveByKey = (e: KeyboardEvent, id: string, i: number) => {
    const to = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : -1;
    if (to < 0 || to >= shown.length) return;
    e.preventDefault();
    change(moved(shown, id, to));
  };
  const resize = (slot: WidgetSlot, size: WidgetSize) => change(shown.map((s) => (s.id === slot.id ? { ...s, size } : s)));

  return (
    <section ref={board} className={`board ${editing ? 'editing' : ''}`} aria-label={label}>
      {editing && (
        <div className="board-bar">
          <span className="grow small muted">{t('widgets.hint')}</span>
          <button className="btn small" onClick={() => setEditing(false)}>{t('common.done')}</button>
        </div>
      )}
      <div className="board-grid" onPointerDown={down} onPointerMove={move} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
        onContextMenu={(e) => e.preventDefault()}
        onClickCapture={(e) => { if (held.current) { held.current = false; e.preventDefault(); e.stopPropagation(); } }}>
        {shown.map((slot, i) => {
          const kind = byId.get(slot.id)!;
          const content = kind.render(slot.size);
          if (content === null && !editing) return null;
          const other = kind.sizes.find((s) => s !== slot.size);
          return (
            <div key={slot.id} data-widget={slot.id} className={`widget ${slot.size} ${slot.id === dragging ? 'dragging' : ''}`} style={{ '--i': i } as CSSProperties}>
              <div className="widget-body" aria-hidden={editing || undefined}>
                {content ?? <div className="card widget-empty"><div className="title">{kind.title}</div><div className="small muted">{t('widgets.nothingToday')}</div></div>}
              </div>
              {editing && (
                <>
                  <button className="widget-remove" aria-label={t('widgets.remove', { widget: kind.title })} onClick={() => change(shown.filter((s) => s.id !== slot.id))}>
                    <span aria-hidden="true">−</span>
                  </button>
                  <button className="widget-move" aria-label={t('widgets.move', { widget: kind.title })} onPointerDown={() => setDragging(slot.id)} onKeyDown={(e) => moveByKey(e, slot.id, i)}>
                    {Icons.move}
                  </button>
                  {other && (
                    <button className="widget-size" aria-label={t(other === 'full' ? 'widgets.makeWide' : 'widgets.makeSmall', { widget: kind.title })} onClick={() => resize(slot, other)}>
                      {other === 'full' ? Icons.expand : Icons.shrink}
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
        {editing && (
          <button className="widget-add" disabled={missing.length === 0} onClick={() => setAdding(true)}>
            {Icons.plus}{t(missing.length === 0 ? 'widgets.allOn' : 'widgets.add')}
          </button>
        )}
      </div>
      {!editing && <button className="board-edit" onClick={() => setEditing(true)}>{t('widgets.edit')}</button>}
      {adding && (
        <Modal title={t('widgets.addTitle')} onClose={() => setAdding(false)}>
          <div className="stack">
            {WIDGET_GROUPS.map((group) => [group, missing.filter((k) => k.group === group)] as const).filter(([, list]) => list.length > 0).map(([group, list]) => (
              <section key={group} className="stack" aria-label={t(`widgets.group.${group}`)}>
                <h3 className="eyebrow widget-group">{t(`widgets.group.${group}`)}</h3>
                {list.map((k) => (
                  <button key={k.id} className="menu-item" aria-label={t('widgets.addOne', { widget: k.title })}
                    onClick={() => { change([...shown, { id: k.id, size: k.sizes[0]! }]); setAdding(false); }}>
                    <span className="title">{k.title}</span><br /><span className="small muted">{k.description}</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
};
