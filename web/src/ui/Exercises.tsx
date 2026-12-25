import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import {
  EQUIPMENT, MUSCLES, customExerciseId, customToInfo, noFilter,
  type CustomExercise, type Equipment, type ExerciseFilter, type ExerciseInfo, type Muscle,
} from '../domain/catalog';
import { addExercise, addPlannedExercise } from '../domain/edit';
import { newId } from '../domain/id';
import type { PlanDay } from '../domain/plan';
import { restAfterOf, restOf, type ExercisePlan } from '../domain/workout';
import { t } from '../i18n';
import {
  categoryLabel, equipmentLabel, kindLabel, levelLabel, muscleLabel, parseNumber,
} from './format';
import { useAsync, useToast } from './hooks';
import { ConfirmDialog, Empty, Icons, Loading, Modal, PageHeader, RoundActions, RestWheel, Segmented, useDebounced } from './kit';
import { MuscleMap, levelsOf } from './MuscleMap';
import { ExerciseProgressSection } from './Progress';
import {
  DEFAULT_HOLD, NEW_AMOUNT, ProgressionFields, RepsAndLoad, Stepper, amountText, parseAmount, parseProgression, progressionText, type AmountText,
} from './SetFields';
import { readSharing, writeSharing } from './sharing';

/** Makes up an exercise, or edits one. Only the name is needed; it is kept on this device. */
const CustomExerciseDialog = ({ initialName = '', exercise, onSaved, onClose }: {
  initialName?: string; exercise?: CustomExercise; onSaved: (exercise: CustomExercise) => void; onClose: () => void;
}) => {
  const { repos, exerciseContributions } = useContainer();
  const [sharing, setSharing] = useState(() => readSharing('exercises') === 'yes');
  const asksToShare = exerciseContributions !== null && !exercise;
  const [name, setName] = useState((exercise?.name ?? initialName).slice(0, 120));
  const [muscle, setMuscle] = useState<Muscle | ''>(exercise?.muscle ?? '');
  const [helping, setHelping] = useState<readonly Muscle[]>(exercise?.secondaryMuscles ?? []);
  const [equipment, setEquipment] = useState<Equipment | ''>(exercise?.equipment ?? '');
  const [notes, setNotes] = useState(exercise?.notes ?? '');
  const valid = name.trim() !== '';

  const chooseMain = (m: Muscle | '') => { setMuscle(m); setHelping(helping.filter((h) => h !== m)); };
  const removeHelping = (m: Muscle) => setHelping(helping.filter((h) => h !== m));
  /** The first muscle tapped is the main one, the next ones help; tapping one again takes it off. */
  const tap = (m: Muscle) => {
    if (m === muscle) setMuscle('');
    else if (helping.includes(m)) removeHelping(m);
    else if (muscle === '') setMuscle(m);
    else setHelping([...helping, m]);
  };

  const save = async () => {
    if (!valid) return;
    const saved: CustomExercise = {
      id: exercise?.id ?? customExerciseId(newId()),
      name: name.trim(),
      muscle: muscle || null,
      secondaryMuscles: helping,
      equipment: equipment || null,
      notes: notes.trim(),
    };
    await repos.customExercises.save(saved);
    if (asksToShare && sharing) exerciseContributions.send(saved).catch(() => {}); // a favour to us: never the person's problem
    onSaved(saved);
    onClose();
  };

  return (
    <Modal title={t(exercise ? 'exercises.editOwn' : 'exercises.newOwn')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="small muted">{t('exercises.savedHere')}</p>
        <label className="stack"><span className="small muted">{t('exercises.name')}</span>
          <input className="field" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <p className="small muted">{t('exercises.tapMuscles')}</p>
        <MuscleMap label={t('exercises.tapMusclesMap')} onPick={tap}
          levels={levelsOf([{ primaryMuscles: muscle ? [muscle] : [], secondaryMuscles: helping }])} />
        <label className="stack"><span className="small muted">{t('exercises.mainMuscle')}</span>
          <select className="field" value={muscle} onChange={(e) => chooseMain(e.target.value as Muscle | '')}>
            <option value="">{t('exercises.notSet')}</option>
            {MUSCLES.map((m) => <option key={m} value={m}>{muscleLabel(m)}</option>)}
          </select></label>
        <label className="stack"><span className="small muted">{t('exercises.alsoWorksOptional')}</span>
          <select className="field" value="" onChange={(e) => setHelping([...helping, e.target.value as Muscle])}>
            <option value="" disabled>{t('exercises.addMuscle')}</option>
            {MUSCLES.filter((m) => m !== muscle && !helping.includes(m)).map((m) => <option key={m} value={m}>{muscleLabel(m)}</option>)}
          </select></label>
        {helping.length > 0 && (
          <div className="active-filters" role="group" aria-label={t('exercises.musclesThatHelp')}>
            {helping.map((m) => (
              <button key={m} type="button" className="filter-chip" aria-label={t('exercises.removeMuscle', { muscle: muscleLabel(m) })} onClick={() => removeHelping(m)}>{muscleLabel(m)}{Icons.close}</button>
            ))}
          </div>
        )}
        <label className="stack"><span className="small muted">{t('exercises.equipmentOptional')}</span>
          <select className="field" value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment | '')}>
            <option value="">{t('exercises.notSet')}</option>
            {EQUIPMENT.map((q) => <option key={q} value={q}>{equipmentLabel(q)}</option>)}
          </select></label>
        <label className="stack"><span className="small muted">{t('exercises.notesOptional')}</span>
          <textarea className="field" rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
        {asksToShare && (
          <>
            <label className="row">
              <span className="grow">{t('exercises.share')}</span>
              <input type="checkbox" className="switch" checked={sharing} onChange={(e) => { setSharing(e.target.checked); writeSharing('exercises', e.target.checked ? 'yes' : 'no'); }} />
            </label>
            <p className="small muted">{t('exercises.shareAbout')}</p>
          </>
        )}
        <RoundActions label={t('common.save')} disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** Search box, filters and the matching exercises. [onPick] turns rows into buttons; otherwise they open the detail page. */
export const ExerciseBrowser = ({ onPick }: { onPick?: (exercise: ExerciseInfo) => void }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const [creating, setCreating] = useState(false);
  const [version, setVersion] = useState(0); // bumped when an exercise is made, so the list shows it
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ExerciseFilter>(noFilter);
  const debounced = useDebounced(query);
  const result = useAsync(() => repos.exercises.search(debounced, filter), [debounced, filter, version]);
  // While a new search loads, keep showing the last results instead of emptying the list: nothing
  // flickers, and a tap on a row can never land on one that is about to be replaced.
  const last = useRef<readonly ExerciseInfo[]>([]);
  if (result.state === 'ready') last.current = result.value;
  const rows = result.state === 'ready' ? result.value : last.current;

  const [showFilters, setShowFilters] = useState(false);
  const active = [
    ...(filter.muscle ? [{ name: muscleLabel(filter.muscle), clear: () => setFilter({ ...filter, muscle: null }) }] : []),
    ...(filter.equipment ? [{ name: equipmentLabel(filter.equipment), clear: () => setFilter({ ...filter, equipment: null }) }] : []),
  ];

  const pills = <T extends string>(label: string, options: readonly T[], names: (value: T) => string, value: T | null, set: (v: T | null) => void) => (
    <div className="filter-group">
      <div className="filter-title">{label}</div>
      <div className="pills wrap" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o} className={`pill ${value === o ? 'on' : ''}`} aria-pressed={value === o} onClick={() => set(value === o ? null : o)}>
            {names(o)}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <div className="search-row">
        <label className="search-field">
          {Icons.search}
          <input type="search" value={query} placeholder={t('exercises.search')} aria-label={t('exercises.search')} enterKeyHint="done"
            onChange={(e) => setQuery(e.target.value)} />
          {query && <button type="button" className="search-clear" aria-label={t('exercises.clearSearch')} onClick={() => setQuery('')}>{Icons.close}</button>}
        </label>
        <button className={`icon-btn filter-btn ${showFilters ? 'on' : ''}`} aria-label={t('exercises.filters')} aria-expanded={showFilters}
          onClick={() => setShowFilters(!showFilters)}>
          {Icons.filter}{active.length > 0 && <span className="count" aria-hidden="true">{active.length}</span>}
        </button>
      </div>
      {showFilters && (
        <div className="filter-panel" role="region" aria-label={t('exercises.filterExercises')}>
          <MuscleMap label={t('exercises.tapToFilter')} levels={new Map(filter.muscle ? [[filter.muscle, 1]] : [])}
            onPick={(muscle) => setFilter({ ...filter, muscle: filter.muscle === muscle ? null : muscle })} />
          {pills<Muscle>(t('exercises.muscle'), MUSCLES, muscleLabel, filter.muscle, (muscle) => setFilter({ ...filter, muscle }))}
          {pills<Equipment>(t('exercises.equipment'), EQUIPMENT, equipmentLabel, filter.equipment, (equipment) => setFilter({ ...filter, equipment }))}
        </div>
      )}
      {active.length > 0 && (
        <div className="active-filters" aria-label={t('exercises.activeFilters')} role="group">
          {active.map((f) => (
            <button key={f.name} className="filter-chip" aria-label={t('exercises.removeFilter', { filter: f.name })} onClick={f.clear}>{f.name}{Icons.close}</button>
          ))}
          <button className="link" onClick={() => setFilter(noFilter)}>{t('exercises.clearFilters')}</button>
        </div>
      )}
      <button className="add-row" onClick={() => setCreating(true)}>{Icons.plus}{t('exercises.addOwn')}</button>
      {creating && (
        <CustomExerciseDialog
          initialName={query.trim()}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setVersion((v) => v + 1);
            if (onPick) onPick(customToInfo(saved)); // carry on to adding it
            else toast(t('exercises.savedOwn', { name: saved.name }));
          }}
        />
      )}
      {result.state === 'loading' && rows.length === 0 && <Loading />}
      {result.state === 'failed' && <Empty>{t('exercises.loadFailedReload')}</Empty>}
      {result.state === 'ready' && result.value.length === 0 && <Empty>{t('exercises.noMatch')}</Empty>}
      <div className="exercise-grid">
        {rows.slice(0, 100).map((e) => {
          const body = (
            <>
              <span className="exercise-photo">
                {e.imageUrls[0] ? <img src={e.imageUrls[0]} alt="" loading="lazy" /> : Icons.workout}
                {onPick && <span className="exercise-add" aria-hidden="true">{Icons.plus}</span>}
              </span>
              <span className="exercise-name">{e.name}</span>
              <span className="exercise-about">
                {e.custom && <><span className="badge">{t('exercises.yours')}</span> </>}
                {[e.primaryMuscles.map((m) => muscleLabel(m)).join(', ') || categoryLabel(e.category), e.equipment && equipmentLabel(e.equipment)].filter(Boolean).join(' · ')}
              </span>
            </>
          );
          return onPick
            ? <button key={e.id} className="exercise-box" onClick={() => onPick(e)}>{body}</button>
            : <Link key={e.id} className="exercise-box" to={`/exercises/${encodeURIComponent(e.id)}`}>{body}</Link>;
        })}
      </div>
      {rows.length > 100 && <p className="small muted">{t('exercises.showing', { shown: 100, total: rows.length })}</p>}
    </>
  );
};

const NEXT_KIND = { working: 'warmup', warmup: 'drop', drop: null } as const;
/** True when one amount says it all: the sets are the same, and working ones. */
const areAlike = (amounts: readonly AmountText[]) => amounts.every((a) => a.kind === null && JSON.stringify(a) === JSON.stringify(amounts[0]));

/**
 * What an exercise trains, then its sets, reps, weight and rests: to add [exercise], or to edit
 * [current], an exercise of a plan, which can also have a superset and a progression.
 */
export const ExerciseSetupDialog = ({ exercise, current, onSubmit, onDelete, onClose }: {
  exercise: ExerciseInfo | null; current?: ExercisePlan; onSubmit: (plan: ExercisePlan) => void; onDelete?: () => void; onClose: () => void;
}) => {
  const originalName = current?.name ?? exercise?.name ?? '';
  const [title, setTitle] = useState(originalName);
  const [renaming, setRenaming] = useState(false);
  const [sets, setSets] = useState(String(current?.sets.length || 3));
  const [tab, setTab] = useState<'sets' | 'rest' | 'more'>('sets');
  // One amount for all the sets, or with [perSet] one each; a set without its own takes the last one.
  const [amounts, setAmounts] = useState<readonly AmountText[]>(() => (current?.sets.length ? current.sets.map(amountText) : [NEW_AMOUNT]));
  const [perSet, setPerSet] = useState(() => !areAlike(amounts));
  const [notes, setNotes] = useState(current?.notes ?? '');
  const [rest, setRest] = useState(restOf(current ?? {}));
  const [restAfter, setRestAfter] = useState(restAfterOf(current ?? {}));
  const [superset, setSuperset] = useState(current?.supersetWithNext ?? false);
  const [progression, setProgression] = useState(() => progressionText(current?.progression));
  const parsedProgression = parseProgression(progression);
  const n = parseNumber(sets);
  const count = n !== null && n >= 1 && n <= 50 && Number.isInteger(n) ? n : 0;
  const shared: AmountText = { ...(amounts.find((a) => a.kind === null) ?? amounts[0]!), kind: null };
  const timed = shared.seconds !== null;
  const amountOf = (i: number): AmountText => (perSet ? amounts[i] ?? { ...amounts.at(-1)!, kind: null } : shared);
  const changeAmount = (i: number, amount: AmountText) =>
    setAmounts(perSet ? Array.from({ length: count }, (_, j) => (j === i ? amount : amountOf(j))) : [amount]);
  const planned = Array.from({ length: count }, (_, i) => parseAmount(amountOf(i))).filter((s) => s !== null);
  const valid = title.trim() !== '' && count > 0 && planned.length === count && parsedProgression !== undefined;
  const names = (muscles: readonly Muscle[]) => muscles.map((m) => muscleLabel(m)).join(', ');

  const submit = () => {
    if (!valid) return;
    onSubmit({
      name: title.trim(), notes: notes.trim(), catalogId: current ? current.catalogId : exercise?.id ?? null,
      restSeconds: rest, restAfterSeconds: restAfter, sets: planned, supersetWithNext: superset, progression: parsedProgression,
    });
    onClose();
  };
  const endRenaming = () => {
    if (title.trim() === '') setTitle(originalName);
    setRenaming(false);
  };
  return (
    <Modal title={t(current ? 'exercises.editExercise' : 'exercises.addExercise')} onClose={onClose}>
      {current && exercise && <Link className="icon-btn sheet-close" aria-label={t('exercises.howTo')} to={`/exercises/${encodeURIComponent(exercise.id)}`}>{Icons.help}</Link>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="add-head">
          {exercise && exercise.primaryMuscles.length > 0 && <MuscleMap label={t('exercises.musclesWorked')} levels={levelsOf([exercise])} />}
          <div className="grow">
            {renaming ? (
              <input className="field" aria-label={t('exercises.exerciseName')} autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={endRenaming}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); endRenaming(); } }} />
            ) : (
              <div className="add-title"><span className="title">{title}</span>
                <button type="button" className="icon-btn small-icon" aria-label={t('exercises.changeName')} onClick={() => setRenaming(true)}>{Icons.pencil}</button></div>
            )}
            {exercise && exercise.primaryMuscles.length > 0 && <div className="small"><i className="swatch" />{names(exercise.primaryMuscles)}</div>}
            {exercise && exercise.secondaryMuscles.length > 0 && <div className="small muted"><i className="swatch light" />{names(exercise.secondaryMuscles)}</div>}
          </div>
        </div>
        <Segmented<'sets' | 'rest' | 'more'> label={t('exercises.setUp')} value={tab} onChange={setTab}
          options={[{ value: 'sets', label: t('exercises.sets') }, { value: 'rest', label: t('exercises.rest') }, ...(current ? [{ value: 'more', label: t('exercises.more') } as const] : [])]} />
        {tab === 'sets' ? (
          <>
            <div className="sets-row">
              <Stepper label={t('exercises.sets')} value={sets} onChange={setSets} />
              <button type="button" className={`icon-btn ${perSet ? 'on' : ''}`} aria-label={t('exercises.eachSet')} aria-pressed={perSet} onClick={() => setPerSet(!perSet)}>{Icons.pencil}</button>
            </div>
            <div className="two-way">
              <Segmented<'reps' | 'time'> label={t('exercises.countedIn')} value={timed ? 'time' : 'reps'} options={[{ value: 'reps', label: t('metric.reps') }, { value: 'time', label: t('metric.time') }]}
                onChange={(mode) => { if ((mode === 'time') !== timed) setAmounts(amounts.map((a) => ({ ...a, seconds: timed ? null : a.seconds ?? DEFAULT_HOLD }))); }} />
            </div>
            {perSet ? (
              <>
                <ol className="set-rows">
                  {Array.from({ length: count }, (_, i) => {
                    const amount = amountOf(i);
                    return (
                      <li key={i}>
                        <button type="button" className={`set-kind ${amount.kind ?? ''}`} aria-label={t('exercises.kindOfSet', { n: i + 1, kind: amount.kind ? kindLabel(amount.kind) : t('exercises.working') })}
                          onClick={() => changeAmount(i, { ...amount, kind: NEXT_KIND[amount.kind ?? 'working'] })}>
                          {amount.kind ? kindLabel(amount.kind)[0] : i + 1}
                        </button>
                        <RepsAndLoad of={t('exercises.ofSet', { n: i + 1 })} value={amount} onChange={(a) => changeAmount(i, a)} />
                      </li>
                    );
                  })}
                </ol>
                <p className="small muted">{t('exercises.kindHint')}</p>
              </>
            ) : <RepsAndLoad value={amountOf(0)} onChange={(a) => changeAmount(0, a)} />}
          </>
        ) : tab === 'more' ? (
          <>
            <label className="row"><span className="grow">{t('exercises.superset')}</span>
              <input type="checkbox" className="switch" checked={superset} onChange={(e) => setSuperset(e.target.checked)} /></label>
            <ProgressionFields value={progression} onChange={setProgression} />
            {timed && <Stepper label={t('exercises.holds')} value={shared.holds} onChange={(holds) => setAmounts(amounts.map((a) => ({ ...a, holds })))} />}
          </>
        ) : (
          <>
            <RestWheel label={t('exercises.restBetween')} value={rest} onChange={setRest} />
            <RestWheel label={t('exercises.restAfter')} value={restAfter} onChange={setRestAfter} />
          </>
        )}
        <input className="field" aria-label={t('exercises.notes')} placeholder={t('exercises.notesOptional')} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        <RoundActions label={t(current ? 'common.save' : 'exercises.add')} disabled={!valid} onDelete={onDelete} deleteLabel={t('exercises.deleteExercise')} onClose={onClose} />
      </form>
    </Modal>
  );
};

/**
 * Picks a catalogue exercise for a workout (`?workout=ID`) or a plan's day (`?plan=ID&day=N`).
 */
export const ExercisePicker = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const [chosen, setChosen] = useState<ExerciseInfo | null>(null);
  const workoutId = params.get('workout');
  const planId = params.get('plan');
  const day = Number(params.get('day') ?? 0) as PlanDay;

  const add = async (plan: ExercisePlan) => {
    await repos.transaction.run(async () => {
      if (workoutId) {
        const workout = await repos.workouts.getWorkout(workoutId);
        if (workout) await repos.workouts.save(addExercise(workout, plan));
      } else if (planId) {
        const target = await repos.trainingPlans.getPlan(planId);
        if (target) await repos.trainingPlans.save(addPlannedExercise(target, day, plan));
      }
    });
    navigate(-1);
  };

  if (!workoutId && !planId) return <Empty>{t('exercises.chooseWhere')}</Empty>;

  return (
    <>
      <PageHeader back title={t('exercises.addExercise')} />
      <ExerciseBrowser onPick={setChosen} />
      {chosen && <ExerciseSetupDialog exercise={chosen} onClose={() => setChosen(null)} onSubmit={(p) => void add(p)} />}
    </>
  );
};

export const ExerciseDetail = () => {
  const { id = '' } = useParams();
  const { repos } = useContainer();
  const navigate = useNavigate();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const result = useAsync(async () => {
    const info = await repos.exercises.get(id);
    const own = info?.custom ? (await repos.customExercises.getAll()).find((e) => e.id === id) : undefined;
    return info ? { info, own } : null;
  }, [id, version]);

  const found = result.state === 'ready' ? result.value : null;
  const exercise = found?.info;

  return (
    <>
      <PageHeader back title={exercise ? exercise.name : t('exercises.exercise')} />
      {result.state === 'loading' && <Loading />}
      {result.state === 'failed' && <Empty>{t('exercises.loadFailed')}</Empty>}
      {result.state === 'ready' && !exercise && <Empty>{t('exercises.gone')}</Empty>}
      {exercise && (
        <>
          {exercise.imageUrls.length > 0 && (
            <div className="photos">
              {exercise.imageUrls.map((url, i) => (
                <img key={url} className="photo" src={url} loading="lazy" alt={t('exercises.photo', { name: exercise.name, n: i + 1 })} />
              ))}
            </div>
          )}
          <p className="row" style={{ flexWrap: 'wrap' }}>
            {exercise.custom ? (
              <span className="chip">{t('exercises.yourExercise')}</span>
            ) : (
              <>
                <span className="chip">{categoryLabel(exercise.category)}</span>
                <span className="chip">{levelLabel(exercise.level)}</span>
              </>
            )}
            {exercise.equipment && <span className="chip">{equipmentLabel(exercise.equipment)}</span>}
          </p>
          {exercise.primaryMuscles.length > 0 && (
            <section className="card" aria-label={t('exercises.muscles')}>
              <MuscleMap label={t('exercises.musclesWorked')} levels={levelsOf([exercise])} />
              <div className="muscle-legend">
                <p><span className="small muted"><i className="swatch" />{t('exercises.mainMuscles')}</span><br />{exercise.primaryMuscles.map((m) => muscleLabel(m)).join(', ')}</p>
                {exercise.secondaryMuscles.length > 0 && (
                  <p><span className="small muted"><i className="swatch light" />{t('exercises.alsoWorks')}</span><br />{exercise.secondaryMuscles.map((m) => muscleLabel(m)).join(', ')}</p>
                )}
              </div>
            </section>
          )}
          {exercise.instructions.length > 0 && (
            exercise.custom ? (
              <>
                <h2>{t('exercises.notes')}</h2>
                <p style={{ whiteSpace: 'pre-wrap' }}>{exercise.instructions[0]}</p>
              </>
            ) : (
              <>
                <h2>{t('exercises.howTo')}</h2>
                <ol style={{ paddingLeft: 20 }}>{exercise.instructions.map((step, i) => <li key={i} style={{ marginBottom: 8 }}>{step}</li>)}</ol>
              </>
            )
          )}
          {found?.own && (
            <div className="row" style={{ margin: '12px 0' }}>
              <button className="btn secondary" onClick={() => setDialog('edit')}>{t('common.edit')}</button>
              <button className="btn danger" onClick={() => setDialog('delete')}>{t('common.delete')}</button>
            </div>
          )}
          <ExerciseProgressSection name={exercise.name} catalogId={exercise.id} />
          {exercise.custom
            ? <p className="small muted">{t('exercises.savedOnly')}</p>
            : <p className="small muted">{t('exercises.source')}</p>}
        </>
      )}
      {dialog === 'edit' && found?.own && (
        <CustomExerciseDialog exercise={found.own} onClose={() => setDialog(null)} onSaved={() => { setVersion((v) => v + 1); toast(t('exercises.updated')); }} />
      )}
      {dialog === 'delete' && found?.own && (
        <ConfirmDialog
          title={t('exercises.deleteTitle')}
          message={t('exercises.deleteMessage', { name: found.own.name })}
          onClose={() => setDialog(null)}
          onConfirm={() => void repos.customExercises.delete(found.own!.id).then(() => navigate('/workouts?tab=library', { replace: true }))}
        />
      )}
    </>
  );
};
