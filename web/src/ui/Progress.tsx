import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { progressCsv } from '../data/progressExport';
import { newId } from '../domain/id';
import type { TrackedEntry } from '../domain/trainingHistory';
import { observeProgress } from '../domain/useCases';
import {
  METRICS, bestOf, exerciseKey, groupByExercise, newestFirst, oldestFirst, oneRepMax,
  type ExerciseProgress, type Metric, type ProgressEntry,
} from '../domain/progress';
import { t } from '../i18n';
import { workoutPath } from './Day';
import {
  metricLabel, describeEntry, formatDuration, formatKg, formatSeconds, impliedOneRepMax, parseDuration, parseNumber, relativeDay, today,
} from './format';
import { useAsync, useToast } from './hooks';
import { ActionMenu, ConfirmDialog, Empty, Fab, Icons, LineChart, Loading, Modal, RoundActions, PageHeader, useDebounced, type FabAction } from './kit';
import { Stepper } from './SetFields';
import { CSV_FILE, useShareFile } from './Transfer';

/**
 * Progress: measurements of exercises over time (a lift, a rep count, a jump, a hold, a run), each
 * exercise with its trend and its best. Everything can be exported as a CSV file for a spreadsheet.
 */

/** What the dialog starts from: an exercise to add to, or an entry to edit. */
export interface EntryDraft {
  readonly name?: string;
  readonly catalogId?: string | null;
  readonly metric?: Metric;
  readonly edit?: ProgressEntry;
}

/** The exercise box with catalogue suggestions underneath. */
const ExerciseField = ({ name, onChange, onPick, locked }: {
  name: string; onChange: (name: string) => void; onPick: (id: string, name: string) => void; locked: boolean;
}) => {
  const { repos } = useContainer();
  const debounced = useDebounced(name.trim());
  const suggestions = useAsync(
    () => (locked || debounced.length < 2 ? Promise.resolve([]) : repos.exercises.search(debounced, { muscle: null, equipment: null })),
    [debounced, locked],
  );
  return (
    <div className="stack">
      <label className="stack"><span className="small muted">{t('progress.exercise')}</span>
        <input className="field" value={name} maxLength={120} readOnly={locked} onChange={(e) => onChange(e.target.value)} placeholder={t('progress.exercisePlaceholder')} /></label>
      {suggestions.state === 'ready' && suggestions.value.length > 0 && (
        <div className="pills" aria-label={t('progress.suggestions')}>
          {suggestions.value.slice(0, 5).map((e) => (
            <button key={e.id} type="button" className="pill" onClick={() => onPick(e.id, e.name)}>{e.name}</button>
          ))}
        </div>
      )}
    </div>
  );
};

const METRIC_ICON: Record<Metric, ReactNode> = {
  weight: Icons.workout, reps: Icons.sync, length: Icons.height, hold: Icons.pause, time: Icons.stopwatch, distance: Icons.place,
};

/** The measurement to log, a box each: six choices do not fit one row on a phone, and a menu would hide them. */
const MetricPicker = ({ value, onChange }: { value: Metric; onChange: (metric: Metric) => void }) => (
  <div className="choices" role="radiogroup" aria-label={t('progress.measurement')}>
    {METRICS.map((m) => (
      <button key={m} type="button" role="radio" aria-checked={m === value} className="choice" onClick={() => onChange(m)}>{METRIC_ICON[m]}{metricLabel(m)}</button>
    ))}
  </div>
);

/** The text a field starts from when [entry] is edited; empty for any other metric. */
const initialText = (entry: ProgressEntry | undefined, metric: Metric): string => {
  if (entry?.metric !== metric) return '';
  switch (metric) {
    case 'time': return formatDuration(entry.value);
    case 'hold': return String(entry.value);
    case 'distance': return String(entry.value / 1000);
    default: return String(entry.value);
  }
};

/** The most a stored entry accepts: 10,000 km in metres. */
const MAX_VALUE = 10_000_000;

export const AddEntryDialog = ({ draft = {}, onClose }: { draft?: EntryDraft; onClose: () => void }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const editing = draft.edit;
  const [name, setName] = useState(editing?.exerciseName ?? draft.name ?? '');
  const [catalogId, setCatalogId] = useState<string | null>(editing?.catalogId ?? draft.catalogId ?? null);
  const [metric, setMetric] = useState<Metric>(editing?.metric ?? draft.metric ?? 'weight');
  const [weight, setWeight] = useState(initialText(editing, 'weight'));
  const [reps, setReps] = useState(editing?.metric === 'weight' ? String(editing.reps) : initialText(editing, 'reps'));
  const [cm, setCm] = useState(initialText(editing, 'length'));
  const [held, setHeld] = useState(initialText(editing, 'hold'));
  const [time, setTime] = useState(initialText(editing, 'time'));
  const [km, setKm] = useState(initialText(editing, 'distance'));
  const [date, setDate] = useState(editing?.date ?? today());
  const [note, setNote] = useState(editing?.note ?? '');
  const locked = Boolean(draft.name) && !editing;

  const n = (text: string) => parseNumber(text);
  /** The value typed for the chosen metric, in its stored unit; null while it is not a valid one. */
  const parsed: { value: number; reps: number | null } | null = (() => {
    switch (metric) {
      case 'weight': {
        const [kg, r] = [n(weight), n(reps || '1')];
        return kg !== null && kg > 0 && r !== null && Number.isInteger(r) && r >= 1 && r <= 1000 ? { value: kg, reps: r } : null;
      }
      case 'reps': {
        const r = n(reps);
        return r !== null && Number.isInteger(r) && r >= 1 && r <= 100_000 ? { value: r, reps: null } : null;
      }
      case 'length': {
        const c = n(cm);
        return c !== null && c > 0 && c <= 10_000 ? { value: c, reps: null } : null;
      }
      case 'hold': {
        const s = parseDuration(held);
        return s !== null ? { value: s, reps: null } : null;
      }
      case 'time': {
        const s = parseDuration(time);
        return s !== null ? { value: s, reps: null } : null;
      }
      case 'distance': {
        const d = n(km);
        return d !== null && d > 0 && d <= 10_000 ? { value: Math.round(d * 1000), reps: null } : null;
      }
    }
  })();
  const valid = name.trim() !== '' && parsed !== null && parsed.value <= MAX_VALUE && date !== '';

  const save = async () => {
    if (!valid || !parsed) return;
    const entry: ProgressEntry = {
      id: editing?.id ?? newId(),
      exerciseKey: exerciseKey(name, catalogId),
      exerciseName: name.trim(),
      catalogId,
      metric,
      value: parsed.value,
      reps: parsed.reps,
      date,
      note: note.trim(),
    };
    await repos.progress.save(entry);
    toast(t(editing ? 'progress.entryUpdated' : 'progress.saved'));
    onClose();
  };

  const field = (label: string, value: string, set: (v: string) => void, placeholder?: string) => (
    <label className="stack grow"><span className="small muted">{label}</span>
      <input className="field" value={value} maxLength={500} placeholder={placeholder} onChange={(e) => set(e.target.value)} /></label>
  );

  return (
    <Modal title={t(editing ? 'progress.editEntry' : 'progress.log')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <ExerciseField name={name} locked={locked} onChange={(v) => { setName(v); setCatalogId(null); }} onPick={(id, picked) => { setName(picked); setCatalogId(id); }} />
        {!editing && <MetricPicker value={metric} onChange={setMetric} />}
        {metric === 'weight' && (
          <div className="step-fields">
            <Stepper label={t('progress.weightKg')} value={weight} step={2.5} min={0.01} clearable placeholder="0" onChange={setWeight} />
            <Stepper label={t('metric.reps')} value={reps} clearable placeholder="1" onChange={setReps} />
          </div>
        )}
        {metric === 'reps' && <Stepper label={t('progress.repsInOneGo')} value={reps} clearable placeholder="0" onChange={setReps} />}
        {metric === 'length' && <Stepper label={t('progress.lengthCm')} value={cm} min={0.01} clearable placeholder="0" onChange={setCm} />}
        {metric === 'hold' && field(t('progress.timeHeld'), held, setHeld, t('progress.timeHeldPlaceholder'))}
        {metric === 'time' && field(t('metric.time'), time, setTime, t('progress.timePlaceholder'))}
        {metric === 'distance' && <Stepper label={t('progress.distanceKm')} value={km} step={0.5} min={0.01} clearable placeholder="0" onChange={setKm} />}
        <div className="row">
          <label className="stack grow"><span className="small muted">{t('progress.date')}</span>
            <input type="date" className="field" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></label>
          {field(t('progress.noteOptional'), note, setNote)}
        </div>
        {metric === 'weight' && parsed && parsed.reps !== null && parsed.reps > 1 && (
          <p className="small muted" role="status">{t('progress.estimatedMax', { weight: formatKg(oneRepMax(parsed.value, parsed.reps)) })}</p>
        )}
        {metric === 'hold' && parsed && <p className="small muted" role="status">{t('progress.held', { time: formatSeconds(parsed.value) })}</p>}
        <RoundActions label={t('common.save')} disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** Lifts are charted by the one-rep max they imply. */
const TrendChart = ({ entries, metric }: { entries: readonly ProgressEntry[]; metric: Metric }) => (
  <LineChart height={120} label={t('progress.trend', { metric: metricLabel(metric), n: entries.length })}
    points={oldestFirst(entries).map((e) => ({ id: e.id, date: e.date, title: e.date, value: metric === 'weight' ? oneRepMax(e.value, e.reps ?? 1) : e.value }))} />
);

const EntryRow = ({ entry, isBest, onEdit, onDelete }: { entry: TrackedEntry; isBest: boolean; onEdit: () => void; onDelete: () => void }) => (
  <div className="list-item" style={{ cursor: 'default' }}>
    <div className="grow">
      <div className="title">{describeEntry(entry)} {isBest && <span className="badge">{t('progress.best')}</span>}</div>
      <div className="small muted">
        {[entry.date, impliedOneRepMax(entry), entry.note].filter(Boolean).join(' · ')}
      </div>
    </div>
    {entry.workoutId ? <Link className="small" to={workoutPath(entry.date, entry.workoutId)} aria-label={t('progress.workoutOf', { date: entry.date })}>{t('progress.workout')}</Link> : (
      <ActionMenu label={t('progress.optionsFor', { entry: describeEntry(entry), date: entry.date })} actions={[
        { label: t('common.edit'), onSelect: onEdit },
        { label: t('common.delete'), danger: true, onSelect: onDelete },
      ]} />
    )}
  </div>
);

/** All entries of one exercise, grouped by what was measured. */
const MetricSections = ({ entries }: { entries: readonly TrackedEntry[] }) => {
  const { repos } = useContainer();
  const [editing, setEditing] = useState<ProgressEntry | null>(null);
  const [deleting, setDeleting] = useState<ProgressEntry | null>(null);
  return (
    <>
      {METRICS.filter((m) => entries.some((e) => e.metric === m)).map((metric) => {
        const ofMetric = [...entries.filter((e) => e.metric === metric)].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
        const best = bestOf(entries, metric)!;
        return (
          <section key={metric} className="card" aria-label={metricLabel(metric)}>
            <div className="small muted">{t('progress.metricBest', { metric: metricLabel(metric) })}</div>
            <div className="big-number">{describeEntry(best)}</div>
            <div className="small muted">{[best.date, impliedOneRepMax(best)].filter(Boolean).join(' · ')}</div>
            <TrendChart entries={ofMetric} metric={metric} />
            {ofMetric.map((e) => (
              <EntryRow key={e.id} entry={e} isBest={e.id === best.id} onEdit={() => setEditing(e)} onDelete={() => setDeleting(e)} />
            ))}
          </section>
        );
      })}
      {editing && <AddEntryDialog draft={{ edit: editing }} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog title={t('progress.deleteTitle')} message={t('progress.deleteMessage', { entry: describeEntry(deleting), date: deleting.date })} onClose={() => setDeleting(null)}
          onConfirm={() => void repos.progress.delete(deleting.id)} />
      )}
    </>
  );
};

/** The FAB action that hands [entries] out as a CSV file named after [title]. */
const useExportAction = (title: string, entries: readonly ProgressEntry[]): FabAction => {
  const share = useShareFile();
  return {
    label: t('progress.exportCsv'), short: t('progress.export'), icon: Icons.download, disabled: entries.length === 0,
    onSelect: () => void share(title, progressCsv(entries), CSV_FILE),
  };
};

/** The "Progress" tab of Workouts: every exercise with something logged, with its bests. */
export const ProgressTab = () => {
  const entries = useStream((c) => observeProgress(c.repos, today()));
  const [adding, setAdding] = useState(false);
  const exportAll = useExportAction(t('progress.exportTitle', { date: today() }), entries ?? []);
  if (!entries) return <Loading />;
  const groups = groupByExercise(entries);
  return (
    <>
      {groups.length === 0 ? (
        <Empty>{t('progress.nothingTracked')}<br />{t('progress.nothingTrackedAbout')}</Empty>
      ) : (
        <section className="exercise-cards" aria-label={t('progress.title')}>
          {groups.map((g: ExerciseProgress) => (
            <Link key={g.exerciseKey} to={`/progress/${encodeURIComponent(g.exerciseKey)}`} className="exercise-card">
              <span className="grow">
                <span className="exercise-card-name">{g.exerciseName}</span>
                <span className="exercise-card-muscles">{relativeDay(g.lastDate)}</span>
              </span>
              <span className="progress-bests">{g.bests.map((b) => <b key={b.metric}>{describeEntry(b)}</b>)}</span>
            </Link>
          ))}
        </section>
      )}
      <Fab label={t('progress.actions')} actions={[{ label: t('progress.log'), icon: Icons.record, onSelect: () => setAdding(true) }, exportAll]} />
      {adding && <AddEntryDialog onClose={() => setAdding(false)} />}
    </>
  );
};

/** One exercise: a card per measurement with its best, its trend and every entry. */
export const ProgressScreen = () => {
  const { key = '' } = useParams();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const all = useStream((c) => observeProgress(c.repos, today()));
  const entries = all?.filter((e) => e.exerciseKey === key);
  const latest = entries && newestFirst(entries)[0];
  const exportThis = useExportAction(t('progress.exportTitleOf', { name: latest?.exerciseName ?? t('progress.exercise'), date: today() }), entries ?? []);
  if (!entries) return <Loading />;
  if (!latest) {
    return <><PageHeader back title={t('progress.title')} /><Empty>{t('progress.nothingLogged')}<br /><button className="link" onClick={() => navigate('/workouts?tab=progress', { replace: true })}>{t('progress.back')}</button></Empty></>;
  }
  return (
    <>
      <PageHeader back title={latest.exerciseName} subtitle={t('progress.title')} />
      {latest.catalogId && <p><Link to={`/exercises/${encodeURIComponent(latest.catalogId)}`}>{t('progress.howTo')}</Link></p>}
      <MetricSections entries={entries} />
      <Fab label={t('progress.actions')} actions={[{ label: t('progress.log'), icon: Icons.record, onSelect: () => setAdding(true) }, exportThis]} />
      {adding && <AddEntryDialog draft={{ name: latest.exerciseName, catalogId: latest.catalogId }} onClose={() => setAdding(false)} />}
    </>
  );
};

/** Shown on an exercise's page: its bests, and a way to log more. */
export const ExerciseProgressSection = ({ name, catalogId }: { name: string; catalogId: string }) => {
  const all = useStream((c) => observeProgress(c.repos, today()));
  const entries = all?.filter((e) => e.exerciseKey === catalogId);
  const [adding, setAdding] = useState(false);
  if (!entries) return null;
  const bests = METRICS.flatMap((m) => bestOf(entries, m) ?? []);
  return (
    <>
      <h2>{t('progress.title')}</h2>
      <section className="card" aria-label={t('progress.title')}>
        {bests.length === 0 && <p className="muted">{t('progress.nothingLoggedYet')}</p>}
        {bests.map((b) => (
          <div key={b.id} className="row between" style={{ margin: '6px 0' }}>
            <span className="muted">{metricLabel(b.metric)}</span>
            <span><span className="title">{describeEntry(b)}</span> <span className="small muted">{b.date}</span></span>
          </div>
        ))}
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn secondary" onClick={() => setAdding(true)}>{t('progress.log')}</button>
          {entries.length > 0 && <Link to={`/progress/${encodeURIComponent(catalogId)}`}>{t('progress.history')}</Link>}
        </div>
      </section>
      {adding && <AddEntryDialog draft={{ name, catalogId }} onClose={() => setAdding(false)} />}
    </>
  );
};

/** "New best!" after a set that beats every one before. Nothing to save: Progress reads it from the workout. */
export const NewBestPrompt = ({ entry, onClose }: { entry: ProgressEntry; onClose: () => void }) => (
  <div className="card new-best" role="status">
    <div className="grow">
      <div className="title">{t('progress.newBest')}</div>
      <div>{entry.exerciseName}: {describeEntry(entry)}{impliedOneRepMax(entry) ? ` (${impliedOneRepMax(entry)})` : ''}</div>
      <Link className="small" to={`/progress/${encodeURIComponent(entry.exerciseKey)}`}>{t('progress.seeProgress')}</Link>
    </div>
    <button className="icon-btn small-icon" aria-label={t('progress.dismissNewBest')} onClick={onClose}>×</button>
  </div>
);
