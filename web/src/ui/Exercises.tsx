import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import {
  EQUIPMENT, MUSCLES, customExerciseId, customToInfo, noFilter,
  type CustomExercise, type Equipment, type ExerciseFilter, type ExerciseInfo, type Muscle,
} from '../domain/catalog';
import { addExercise, addPlannedExercise, newWorkout } from '../domain/edit';
import { newId } from '../domain/id';
import type { PlanDay } from '../domain/plan';
import { restAfterOf, restOf, type ExercisePlan } from '../domain/workout';
import {
  CATEGORY_LABEL, EQUIPMENT_LABEL, KIND_LABEL, LEVEL_LABEL, MUSCLE_LABEL, parseNumber,
} from './format';
import { useAsync, useToast } from './hooks';
import { ConfirmDialog, Empty, Icons, Loading, Modal, PageHeader, RestWheel, Segmented, useDebounced } from './kit';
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
  const [name, setName] = useState(exercise?.name ?? initialName);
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
    <Modal title={exercise ? 'Edit your exercise' : 'New exercise'} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="small muted">Saved on this device, so you can pick it again next time.</p>
        <label className="stack"><span className="small muted">Name</span>
          <input className="field" value={name} autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <p className="small muted">Tap the muscles it works: the main one first, then those that help. Tap again to remove.</p>
        <MuscleMap label="Tap the muscles this exercise works" onPick={tap}
          levels={levelsOf([{ primaryMuscles: muscle ? [muscle] : [], secondaryMuscles: helping }])} />
        <label className="stack"><span className="small muted">Main muscle (optional)</span>
          <select className="field" value={muscle} onChange={(e) => chooseMain(e.target.value as Muscle | '')}>
            <option value="">Not set</option>
            {MUSCLES.map((m) => <option key={m} value={m}>{MUSCLE_LABEL[m]}</option>)}
          </select></label>
        <label className="stack"><span className="small muted">Also works (optional)</span>
          <select className="field" value="" onChange={(e) => setHelping([...helping, e.target.value as Muscle])}>
            <option value="" disabled>Add a muscle</option>
            {MUSCLES.filter((m) => m !== muscle && !helping.includes(m)).map((m) => <option key={m} value={m}>{MUSCLE_LABEL[m]}</option>)}
          </select></label>
        {helping.length > 0 && (
          <div className="active-filters" role="group" aria-label="Muscles that help">
            {helping.map((m) => (
              <button key={m} type="button" className="filter-chip" aria-label={`Remove ${MUSCLE_LABEL[m]}`} onClick={() => removeHelping(m)}>{MUSCLE_LABEL[m]}{Icons.close}</button>
            ))}
          </div>
        )}
        <label className="stack"><span className="small muted">Equipment (optional)</span>
          <select className="field" value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment | '')}>
            <option value="">Not set</option>
            {EQUIPMENT.map((q) => <option key={q} value={q}>{EQUIPMENT_LABEL[q]}</option>)}
          </select></label>
        <label className="stack"><span className="small muted">Notes (optional)</span>
          <textarea className="field" rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
        {asksToShare && (
          <>
            <label className="row">
              <span className="grow">Share the exercises I add</span>
              <input type="checkbox" className="switch" checked={sharing} onChange={(e) => { setSharing(e.target.checked); writeSharing('exercises', e.target.checked ? 'yes' : 'no'); }} />
            </label>
            <p className="small muted">Sends us the name, muscles and equipment, not your notes or who you are. We may add it to the catalogue for everyone. Change this at any time in Profile.</p>
          </>
        )}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn" disabled={!valid}>Save</button>
        </div>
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
    ...(filter.muscle ? [{ name: MUSCLE_LABEL[filter.muscle], clear: () => setFilter({ ...filter, muscle: null }) }] : []),
    ...(filter.equipment ? [{ name: EQUIPMENT_LABEL[filter.equipment], clear: () => setFilter({ ...filter, equipment: null }) }] : []),
  ];

  const pills = <T extends string>(label: string, options: readonly T[], names: Record<T, string>, value: T | null, set: (v: T | null) => void) => (
    <div className="filter-group">
      <div className="filter-title">{label}</div>
      <div className="pills wrap" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o} className={`pill ${value === o ? 'on' : ''}`} aria-pressed={value === o} onClick={() => set(value === o ? null : o)}>
            {names[o]}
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
          <input type="search" value={query} placeholder="Search exercises" aria-label="Search exercises" enterKeyHint="done"
            onChange={(e) => setQuery(e.target.value)} />
          {query && <button type="button" className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}>{Icons.close}</button>}
        </label>
        <button className={`icon-btn filter-btn ${showFilters ? 'on' : ''}`} aria-label="Filters" aria-expanded={showFilters}
          onClick={() => setShowFilters(!showFilters)}>
          {Icons.filter}{active.length > 0 && <span className="count" aria-hidden="true">{active.length}</span>}
        </button>
      </div>
      {showFilters && (
        <div className="filter-panel" role="region" aria-label="Filter exercises">
          <MuscleMap label="Tap a muscle to see its exercises" levels={new Map(filter.muscle ? [[filter.muscle, 1]] : [])}
            onPick={(muscle) => setFilter({ ...filter, muscle: filter.muscle === muscle ? null : muscle })} />
          {pills<Muscle>('Muscle', MUSCLES, MUSCLE_LABEL, filter.muscle, (muscle) => setFilter({ ...filter, muscle }))}
          {pills<Equipment>('Equipment', EQUIPMENT, EQUIPMENT_LABEL, filter.equipment, (equipment) => setFilter({ ...filter, equipment }))}
        </div>
      )}
      {active.length > 0 && (
        <div className="active-filters" aria-label="Active filters" role="group">
          {active.map((f) => (
            <button key={f.name} className="filter-chip" aria-label={`Remove filter ${f.name}`} onClick={f.clear}>{f.name}{Icons.close}</button>
          ))}
          <button className="link" onClick={() => setFilter(noFilter)}>Clear filters</button>
        </div>
      )}
      <button className="add-row" onClick={() => setCreating(true)}>{Icons.plus}Add your own exercise</button>
      {creating && (
        <CustomExerciseDialog
          initialName={query.trim()}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setVersion((v) => v + 1);
            if (onPick) onPick(customToInfo(saved)); // carry on to adding it
            else toast(`Saved “${saved.name}” to your exercises`);
          }}
        />
      )}
      {result.state === 'loading' && rows.length === 0 && <Loading />}
      {result.state === 'failed' && <Empty>Could not load the exercise catalogue. Check your connection and reload.</Empty>}
      {result.state === 'ready' && result.value.length === 0 && <Empty>No exercises match. Try fewer words or clear a filter.</Empty>}
      <div className="exercise-cards">
        {rows.slice(0, 100).map((e) => {
          const body = (
            <>
              {e.imageUrls[0] && <img className="exercise-card-photo" src={e.imageUrls[0]} alt="" loading="lazy" />}
              <span className="grow">
                <span className="exercise-card-name">{e.name}</span>
                <span className="exercise-card-muscles">{e.primaryMuscles.map((m) => MUSCLE_LABEL[m]).join(', ') || CATEGORY_LABEL[e.category]}</span>
                <span className="exercise-card-tags">
                  {e.custom && <span className="tag yours">Yours</span>}
                  {e.equipment && <span className="tag">{EQUIPMENT_LABEL[e.equipment]}</span>}
                  {!e.custom && <span className="tag">{LEVEL_LABEL[e.level]}</span>}
                </span>
              </span>
              <span className={`exercise-card-go ${onPick ? 'add' : ''}`} aria-hidden="true">{onPick ? Icons.plus : '›'}</span>
            </>
          );
          return onPick
            ? <button key={e.id} className="exercise-card" onClick={() => onPick(e)}>{body}</button>
            : <Link key={e.id} className="exercise-card" to={`/exercises/${encodeURIComponent(e.id)}`}>{body}</Link>;
        })}
      </div>
      {rows.length > 100 && <p className="small muted">Showing 100 of {rows.length}. Refine your search to see others.</p>}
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
  const names = (muscles: readonly Muscle[]) => muscles.map((m) => MUSCLE_LABEL[m]).join(', ');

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
    <Modal title={current ? 'Edit exercise' : 'Add exercise'} onClose={onClose}>
      {current && exercise && <Link className="icon-btn sheet-close" aria-label="How to do it" to={`/exercises/${encodeURIComponent(exercise.id)}`}>{Icons.help}</Link>}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="add-head">
          {exercise && exercise.primaryMuscles.length > 0 && <MuscleMap label="Muscles worked" levels={levelsOf([exercise])} />}
          <div className="grow">
            {renaming ? (
              <input className="field" aria-label="Exercise name" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={endRenaming}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); endRenaming(); } }} />
            ) : (
              <div className="add-title"><span className="title">{title}</span>
                <button type="button" className="icon-btn small-icon" aria-label="Change the name" onClick={() => setRenaming(true)}>{Icons.pencil}</button></div>
            )}
            {exercise && exercise.primaryMuscles.length > 0 && <div className="small"><i className="swatch" />{names(exercise.primaryMuscles)}</div>}
            {exercise && exercise.secondaryMuscles.length > 0 && <div className="small muted"><i className="swatch light" />{names(exercise.secondaryMuscles)}</div>}
          </div>
        </div>
        <Segmented<'sets' | 'rest' | 'more'> label="Set up" value={tab} onChange={setTab}
          options={[{ value: 'sets', label: 'Sets' }, { value: 'rest', label: 'Rest' }, ...(current ? [{ value: 'more', label: 'More' } as const] : [])]} />
        {tab === 'sets' ? (
          <>
            <div className="sets-row">
              <Stepper label="Sets" value={sets} onChange={setSets} />
              <button type="button" className={`icon-btn ${perSet ? 'on' : ''}`} aria-label="Edit each set on its own" aria-pressed={perSet} onClick={() => setPerSet(!perSet)}>{Icons.pencil}</button>
            </div>
            <div className="two-way">
              <Segmented<'reps' | 'time'> label="Counted in" value={timed ? 'time' : 'reps'} options={[{ value: 'reps', label: 'Reps' }, { value: 'time', label: 'Time' }]}
                onChange={(mode) => { if ((mode === 'time') !== timed) setAmounts(amounts.map((a) => ({ ...a, seconds: timed ? null : a.seconds ?? DEFAULT_HOLD }))); }} />
            </div>
            {perSet ? (
              <>
                <ol className="set-rows">
                  {Array.from({ length: count }, (_, i) => {
                    const amount = amountOf(i);
                    return (
                      <li key={i}>
                        <button type="button" className={`set-kind ${amount.kind ?? ''}`} aria-label={`Kind of set ${i + 1}: ${amount.kind ? KIND_LABEL[amount.kind] : 'Working'}`}
                          onClick={() => changeAmount(i, { ...amount, kind: NEXT_KIND[amount.kind ?? 'working'] })}>
                          {amount.kind ? KIND_LABEL[amount.kind][0] : i + 1}
                        </button>
                        <RepsAndLoad of={`, set ${i + 1}`} value={amount} onChange={(a) => changeAmount(i, a)} />
                      </li>
                    );
                  })}
                </ol>
                <p className="small muted">Tap a set's number to make it a warm-up (W) or a drop set (D).</p>
              </>
            ) : <RepsAndLoad value={amountOf(0)} onChange={(a) => changeAmount(0, a)} />}
          </>
        ) : tab === 'more' ? (
          <>
            <label className="row"><span className="grow">Superset with the next exercise</span>
              <input type="checkbox" className="switch" checked={superset} onChange={(e) => setSuperset(e.target.checked)} /></label>
            <ProgressionFields value={progression} onChange={setProgression} />
            {timed && <Stepper label="Holds in each set" value={shared.holds} onChange={(holds) => setAmounts(amounts.map((a) => ({ ...a, holds })))} />}
          </>
        ) : (
          <>
            <RestWheel label="Rest between sets" value={rest} onChange={setRest} />
            <RestWheel label="Rest after the exercise" value={restAfter} onChange={setRestAfter} />
          </>
        )}
        <input className="field" aria-label="Notes" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="row between">
          {onDelete
            ? <button type="button" className="round-btn no" aria-label="Delete exercise" onClick={onDelete}>{Icons.trash}</button>
            : <button type="button" className="round-btn no" aria-label="Cancel" onClick={onClose}>{Icons.close}</button>}
          <button type="submit" className="round-btn yes" aria-label={current ? 'Save' : 'Add'} disabled={!valid}>{Icons.check}</button>
        </div>
      </form>
    </Modal>
  );
};

/**
 * Picks a catalogue exercise for a workout (`?workout=ID`), a plan's day (`?plan=ID&day=N`), or an
 * empty day (`?date=YYYY-MM-DD`), which gets a new workout only once something is added.
 */
export const ExercisePicker = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const [chosen, setChosen] = useState<ExerciseInfo | null>(null);
  const workoutId = params.get('workout');
  const planId = params.get('plan');
  const day = Number(params.get('day') ?? 0) as PlanDay;
  const date = params.get('date');

  const add = async (plan: ExercisePlan) => {
    await repos.transaction.run(async () => {
      if (workoutId) {
        const workout = await repos.workouts.getWorkout(workoutId);
        if (workout) await repos.workouts.save(addExercise(workout, plan));
      } else if (planId) {
        const target = await repos.trainingPlans.getPlan(planId);
        if (target) await repos.trainingPlans.save(addPlannedExercise(target, day, plan));
      } else if (date) {
        await repos.workouts.save(newWorkout(date, 'Workout', [plan]));
      }
    });
    navigate(-1);
  };

  if (!workoutId && !planId && !date) return <Empty>Choose where to add exercises from a workout or a plan.</Empty>;

  return (
    <>
      <PageHeader back title="Add exercise" />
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
      <PageHeader back title={exercise ? exercise.name : 'Exercise'} />
      {result.state === 'loading' && <Loading />}
      {result.state === 'failed' && <Empty>Could not load the exercise catalogue.</Empty>}
      {result.state === 'ready' && !exercise && <Empty>This exercise is no longer in the catalogue.</Empty>}
      {exercise && (
        <>
          {exercise.imageUrls.length > 0 && (
            <div className="photos">
              {exercise.imageUrls.map((url, i) => (
                <img key={url} className="photo" src={url} loading="lazy" alt={`${exercise.name}, photo ${i + 1}`} />
              ))}
            </div>
          )}
          <p className="row" style={{ flexWrap: 'wrap' }}>
            {exercise.custom ? (
              <span className="chip">Your exercise</span>
            ) : (
              <>
                <span className="chip">{CATEGORY_LABEL[exercise.category]}</span>
                <span className="chip">{LEVEL_LABEL[exercise.level]}</span>
              </>
            )}
            {exercise.equipment && <span className="chip">{EQUIPMENT_LABEL[exercise.equipment]}</span>}
          </p>
          {exercise.primaryMuscles.length > 0 && (
            <section className="card" aria-label="Muscles">
              <MuscleMap label="Muscles worked" levels={levelsOf([exercise])} />
              <div className="muscle-legend">
                <p><span className="small muted"><i className="swatch" />Main muscles</span><br />{exercise.primaryMuscles.map((m) => MUSCLE_LABEL[m]).join(', ')}</p>
                {exercise.secondaryMuscles.length > 0 && (
                  <p><span className="small muted"><i className="swatch light" />Also works</span><br />{exercise.secondaryMuscles.map((m) => MUSCLE_LABEL[m]).join(', ')}</p>
                )}
              </div>
            </section>
          )}
          {exercise.instructions.length > 0 && (
            exercise.custom ? (
              <>
                <h2>Notes</h2>
                <p style={{ whiteSpace: 'pre-wrap' }}>{exercise.instructions[0]}</p>
              </>
            ) : (
              <>
                <h2>How to do it</h2>
                <ol style={{ paddingLeft: 20 }}>{exercise.instructions.map((step, i) => <li key={i} style={{ marginBottom: 8 }}>{step}</li>)}</ol>
              </>
            )
          )}
          {found?.own && (
            <div className="row" style={{ margin: '12px 0' }}>
              <button className="btn secondary" onClick={() => setDialog('edit')}>Edit</button>
              <button className="btn danger" onClick={() => setDialog('delete')}>Delete</button>
            </div>
          )}
          <ExerciseProgressSection name={exercise.name} catalogId={exercise.id} />
          {exercise.custom
            ? <p className="small muted">Saved on this device only.</p>
            : <p className="small muted">Exercises and photos: free-exercise-db (public domain).</p>}
        </>
      )}
      {dialog === 'edit' && found?.own && (
        <CustomExerciseDialog exercise={found.own} onClose={() => setDialog(null)} onSaved={() => { setVersion((v) => v + 1); toast('Exercise updated'); }} />
      )}
      {dialog === 'delete' && found?.own && (
        <ConfirmDialog
          title="Delete exercise?"
          message={`“${found.own.name}” will be removed from your exercises. Plans and workouts that used it keep its name, and its progress stays.`}
          onClose={() => setDialog(null)}
          onConfirm={() => void repos.customExercises.delete(found.own!.id).then(() => navigate('/workouts?tab=library', { replace: true }))}
        />
      )}
    </>
  );
};
