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
import { DEFAULT_REST, DEFAULT_REST_AFTER, type ExercisePlan } from '../domain/workout';
import {
  CATEGORY_LABEL, EQUIPMENT_LABEL, LEVEL_LABEL, MUSCLE_LABEL, parseNumber,
} from './format';
import { useAsync, useToast } from './hooks';
import { ConfirmDialog, Empty, Icons, Loading, Modal, PageHeader, RestWheel, Segmented, useDebounced } from './kit';
import { MuscleMap, levelsOf } from './MuscleMap';
import { ExerciseProgressSection } from './Progress';
import { DEFAULT_HOLD, RepsAndLoad, Stepper, parseAmount, type AmountText } from './SetFields';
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

/** What a new exercise trains, then its sets, reps, weight and rests. [onSubmit] also says whether to pick another one next. */
const AddExerciseDialog = ({ exercise, onSubmit, onClose }: {
  exercise: ExerciseInfo; onSubmit: (plan: ExercisePlan, pickAnother: boolean) => void; onClose: () => void;
}) => {
  const [title, setTitle] = useState(exercise.name);
  const [renaming, setRenaming] = useState(false);
  const [sets, setSets] = useState('3');
  const [tab, setTab] = useState<'sets' | 'rest'>('sets');
  // One amount for all the sets, or with [perSet] one each; a set without its own takes the last one.
  const [amounts, setAmounts] = useState<readonly AmountText[]>([{ reps: '10', weight: '', seconds: null }]);
  const [perSet, setPerSet] = useState(false);
  const [notes, setNotes] = useState('');
  const [rest, setRest] = useState(DEFAULT_REST);
  const [restAfter, setRestAfter] = useState(DEFAULT_REST_AFTER);
  const n = parseNumber(sets);
  const count = n !== null && n >= 1 && n <= 50 && Number.isInteger(n) ? n : 0;
  const timed = amounts[0]!.seconds !== null;
  const amountOf = (i: number) => amounts[perSet ? i : 0] ?? amounts.at(-1)!;
  const changeAmount = (i: number, amount: AmountText) =>
    setAmounts(perSet ? Array.from({ length: count }, (_, j) => (j === i ? amount : amountOf(j))) : [amount]);
  const planned = Array.from({ length: count }, (_, i) => parseAmount(timed ? { ...amountOf(i), reps: '1' } : amountOf(i))).filter((s) => s !== null);
  const valid = title.trim() !== '' && count > 0 && planned.length === count;
  const names = (muscles: readonly Muscle[]) => muscles.map((m) => MUSCLE_LABEL[m]).join(', ');

  const submit = (pickAnother: boolean) => {
    if (!valid) return;
    onSubmit({
      name: title.trim(), notes: notes.trim(), catalogId: exercise.id, restSeconds: rest, restAfterSeconds: restAfter, sets: planned,
    }, pickAnother);
    onClose();
  };
  const endRenaming = () => {
    if (title.trim() === '') setTitle(exercise.name);
    setRenaming(false);
  };
  return (
    <Modal title="Add exercise" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(false); }}>
        <div className="add-head">
          {exercise.primaryMuscles.length > 0 && <MuscleMap label="Muscles worked" levels={levelsOf([exercise])} />}
          <div className="grow">
            {renaming ? (
              <input className="field" aria-label="Exercise name" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={endRenaming}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); endRenaming(); } }} />
            ) : (
              <div className="add-title"><span className="title">{title}</span>
                <button type="button" className="icon-btn small-icon" aria-label="Change the name" onClick={() => setRenaming(true)}>{Icons.pencil}</button></div>
            )}
            {exercise.primaryMuscles.length > 0 && <div className="small"><i className="swatch" />{names(exercise.primaryMuscles)}</div>}
            {exercise.secondaryMuscles.length > 0 && <div className="small muted"><i className="swatch light" />{names(exercise.secondaryMuscles)}</div>}
          </div>
        </div>
        <Segmented<'sets' | 'rest'> label="Set up" value={tab} onChange={setTab} options={[{ value: 'sets', label: 'Sets' }, { value: 'rest', label: 'Rest' }]} />
        {tab === 'sets' ? (
          <>
            <Stepper label="Sets" value={sets} onChange={setSets} />
            <label className="either"><span className={timed ? 'muted' : ''}>Reps</span>
              <input type="checkbox" className="switch" aria-label="Time instead of reps" checked={timed}
                onChange={(e) => setAmounts(amounts.map((a) => ({ ...a, seconds: e.target.checked ? DEFAULT_HOLD : null })))} />
              <span className={timed ? '' : 'muted'}>Time</span></label>
            {perSet ? (
              <ol className="set-rows">
                {Array.from({ length: count }, (_, i) => (
                  <li key={i}><span className="muted">{i + 1}</span><RepsAndLoad of={`, set ${i + 1}`} value={amountOf(i)} onChange={(a) => changeAmount(i, a)} /></li>
                ))}
              </ol>
            ) : <RepsAndLoad value={amountOf(0)} onChange={(a) => changeAmount(0, a)} />}
            <button type="button" className="link" onClick={() => { setPerSet(!perSet); setAmounts([amounts[0]!]); }}>
              {perSet ? 'Same for all sets' : 'Different for each set'}</button>
          </>
        ) : (
          <>
            <RestWheel label="Rest between sets" value={rest} onChange={setRest} />
            <RestWheel label="Rest after the exercise" value={restAfter} onChange={setRestAfter} />
          </>
        )}
        <input className="field" aria-label="Notes" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="row between">
          <button type="button" className="round-btn no" aria-label="Cancel" onClick={onClose}>{Icons.close}</button>
          <button type="button" className="btn secondary" disabled={!valid} onClick={() => submit(true)}>Add and pick another</button>
          <button type="submit" className="round-btn yes" aria-label="Add" disabled={!valid}>{Icons.check}</button>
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
  const [added, setAdded] = useState<readonly string[]>([]);
  // On an empty day the first exercise makes the workout, and the next ones join it.
  const [startedId, setStartedId] = useState<string | null>(null);
  const workoutId = params.get('workout') ?? startedId;
  const planId = params.get('plan');
  const day = Number(params.get('day') ?? 0) as PlanDay;
  const date = params.get('date');

  const add = async (plan: ExercisePlan, pickAnother: boolean) => {
    await repos.transaction.run(async () => {
      if (workoutId) {
        const workout = await repos.workouts.getWorkout(workoutId);
        if (workout) await repos.workouts.save(addExercise(workout, plan));
      } else if (planId) {
        const target = await repos.trainingPlans.getPlan(planId);
        if (target) await repos.trainingPlans.save(addPlannedExercise(target, day, plan));
      } else if (date) {
        const started = newWorkout(date, 'Workout', [plan]);
        await repos.workouts.save(started);
        setStartedId(started.id);
      }
    });
    if (pickAnother) setAdded([...added, plan.name]);
    else navigate(-1);
  };

  if (!workoutId && !planId && !date) return <Empty>Choose where to add exercises from a workout or a plan.</Empty>;

  return (
    <>
      <PageHeader back title="Add exercise" subtitle={added.length > 0 ? `${added.length} added: ${added.join(', ')}` : undefined}
        actions={added.length > 0 && <button className="btn small" onClick={() => navigate(-1)}>Done</button>} />
      <ExerciseBrowser onPick={setChosen} />
      {chosen && <AddExerciseDialog exercise={chosen} onClose={() => setChosen(null)} onSubmit={(p, pickAnother) => void add(p, pickAnother)} />}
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
