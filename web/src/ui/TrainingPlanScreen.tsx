import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { deletePlannedExercise, deletePlannedSet, updatePlannedExercise, updatePlannedSet } from '../domain/edit';
import { daysOf } from '../domain/plan';
import { sessionOnDay, type PlannedExercise, type PlannedSet, type TrainingPlan } from '../domain/trainingPlan';
import { addPlannedSetLikeLast } from '../domain/useCases';
import { kindOf, secondsOf, type SetPlan } from '../domain/workout';
import { KIND_LABEL, dayName, describeProgression, formatKg, parseNumber, shortDayName, setSummary, setWork } from './format';
import { ActionMenu, ConfirmDialog, Empty, Fab, Icons, Loading, Modal, PageHeader } from './kit';
import { PlanMenu, TRAINING_TEXTS, usePlanDay } from './Plans';
import { SetKindPicker } from './SetFields';
import { ShareButton } from './Transfer';
import { ExerciseDialog, restLine } from './WorkoutCard';

const PlannedSetDialog = ({ number, set, onSave, onDelete, onClose }: {
  number: number; set: PlannedSet; onSave: (set: SetPlan) => void; onDelete: () => void; onClose: () => void;
}) => {
  const [reps, setReps] = useState(String(set.reps));
  const [seconds, setSeconds] = useState(secondsOf(set) === null ? '' : String(secondsOf(set)));
  const [weight, setWeight] = useState(set.weight === null ? '' : String(set.weight));
  const [kind, setKind] = useState(kindOf(set));
  const r = parseNumber(reps);
  const sec = parseNumber(seconds);
  const w = parseNumber(weight);
  const valid = r !== null && r >= 1 && Number.isInteger(r)
    && (seconds.trim() === '' || (sec !== null && sec >= 1 && Number.isInteger(sec)))
    && (weight.trim() === '' || (w !== null && w >= 0));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onSave({ reps: r, weight: w, seconds: sec, kind });
    onClose();
  };
  return (
    <Modal title={`Set ${number}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <SetKindPicker value={kind} onChange={setKind} />
        <div className="row">
          <label className="stack grow"><span className="small muted">Reps</span>
            <input className="field" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} /></label>
          <label className="stack grow"><span className="small muted">Seconds</span>
            <input className="field" inputMode="numeric" value={seconds} onChange={(e) => setSeconds(e.target.value)} /></label>
          <label className="stack grow"><span className="small muted">kg</span>
            <input className="field" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label>
        </div>
        <p className="small muted">Leave kg empty for bodyweight. Seconds are for timed sets: a 45 s hold is 1 rep of 45 seconds.</p>
        <div className="actions">
          <button type="button" className="btn danger" onClick={() => { onDelete(); onClose(); }}>Delete set</button>
          <button type="submit" className="btn" disabled={!valid}>Save</button>
        </div>
      </form>
    </Modal>
  );
};

type Dialog =
  | { kind: 'edit'; exercise: PlannedExercise } | { kind: 'delete'; exercise: PlannedExercise }
  | { kind: 'set'; set: PlannedSet; number: number };

const PlanBody = ({ plan }: { plan: TrainingPlan }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const days = daysOf(plan.recurrence);
  const [day, setDay] = usePlanDay(days);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const session = sessionOnDay(plan, day);
  const save = (p: TrainingPlan) => void repos.trainingPlans.save(p);

  return (
    <>
      {plan.recurrence === 'weekly' && (
        <div className="pills" role="tablist" aria-label="Day of the week">
          {days.map((d) => (
            <button key={d} role="tab" aria-selected={d === day} className={`pill ${d === day ? 'on' : ''}`} onClick={() => setDay(d)}>
              {shortDayName(d)}{sessionOnDay(plan, d).length > 0 ? ' •' : ''}
            </button>
          ))}
        </div>
      )}

      {session.length === 0 && (
        <Empty>
          {plan.recurrence === 'daily'
            ? <>No exercises yet.<br />Tap + to build this workout.</>
            : <>Rest day.<br />Tap + to train on {dayName(day)}.</>}
        </Empty>
      )}

      {session.map((exercise, index) => (
        <section key={exercise.id} className="card" aria-label={exercise.name}>
          <div className="row between">
            <div className="grow">
              {exercise.catalogId
                ? <Link className="title" to={`/exercises/${encodeURIComponent(exercise.catalogId)}`}>{exercise.name}</Link>
                : <span className="title">{exercise.name}</span>}
              <div className="small muted">
                {exercise.notes ? `${exercise.notes} · ` : ''}{setSummary(exercise.sets)}
                {restLine(exercise) ? ` · Rest ${restLine(exercise)}` : ''}
              </div>
              {(exercise.progression || (exercise.supersetWithNext && index < session.length - 1)) && (
                <div className="chips" style={{ marginTop: 6 }}>
                  {exercise.progression && <span className="chip done">{describeProgression(exercise.progression)}</span>}
                  {exercise.supersetWithNext && index < session.length - 1 && <span className="chip">Superset with {session[index + 1]!.name}</span>}
                </div>
              )}
            </div>
            <ActionMenu label={`${exercise.name} options`} actions={[
              { label: 'Add set', onSelect: () => void addPlannedSetLikeLast(repos, plan.id, exercise.id) },
              { label: 'Edit', onSelect: () => setDialog({ kind: 'edit', exercise }) },
              { label: 'Delete', danger: true, onSelect: () => setDialog({ kind: 'delete', exercise }) },
            ]} />
          </div>
          {exercise.sets.map((set, setIndex) => (
            <button key={set.id} className="list-item" onClick={() => setDialog({ kind: 'set', set, number: setIndex + 1 })}>
              <span className="grow"><span className="title">Set {setIndex + 1}</span>{' '}
                <span className="muted">{setWork(set)}{set.weight !== null ? ` × ${formatKg(set.weight)}` : ''}</span>{kindOf(set) && <> <span className="chip">{KIND_LABEL[kindOf(set)!]}</span></>}</span>
              <span className="muted">›</span>
            </button>
          ))}
        </section>
      ))}

      <Fab label="Add to this workout" actions={[{ label: 'Add exercise', icon: Icons.workout, onSelect: () => navigate(`/exercises/pick?plan=${plan.id}&day=${day}`) }]} />

      {dialog?.kind === 'edit' && (
        <ExerciseDialog planned exercise={dialog.exercise} onClose={() => setDialog(null)}
          onSave={(details) => save(updatePlannedExercise(plan, dialog.exercise.id, details))} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title="Delete exercise?" message={`“${dialog.exercise.name}” and its sets will be removed.`} onClose={() => setDialog(null)}
          onConfirm={() => save(deletePlannedExercise(plan, dialog.exercise.id))} />
      )}
      {dialog?.kind === 'set' && (
        <PlannedSetDialog number={dialog.number} set={dialog.set} onClose={() => setDialog(null)}
          onSave={(set) => save(updatePlannedSet(plan, dialog.set.id, set))}
          onDelete={() => save(deletePlannedSet(plan, dialog.set.id))} />
      )}
    </>
  );
};

export const TrainingPlanScreen = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const plan = useStream((c) => c.repos.trainingPlans.observePlan(id), [id]);

  if (plan === undefined) return <Loading />;
  if (plan === null) {
    return <Empty>This workout no longer exists.<br /><button className="link" onClick={() => navigate('/workouts', { replace: true })}>Back to workouts</button></Empty>;
  }

  return (
    <>
      <PageHeader back title={plan.name} subtitle={`${plan.recurrence === 'daily' ? 'Daily' : 'Weekly'}${plan.isActive ? ' · Active' : ''}`}
        actions={<>
          <ShareButton kind="training_plan" data={plan} title={plan.name} />
          <PlanMenu plan={plan} repo={repos.trainingPlans} texts={TRAINING_TEXTS} afterDelete={() => navigate('/workouts', { replace: true })} />
        </>} />
      <PlanBody key={plan.id} plan={plan} />
    </>
  );
};
