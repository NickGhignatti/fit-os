import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { deletePlannedExercise, replacePlannedExercise } from '../domain/edit';
import { daysOf } from '../domain/plan';
import { sessionOnDay, type PlannedExercise, type TrainingPlan } from '../domain/trainingPlan';
import type { ExercisePlan } from '../domain/workout';
import { ExerciseSetupDialog } from './Exercises';
import { dayName, describeProgression, setSummary, shortDayName } from './format';
import { useAsync } from './hooks';
import { ConfirmDialog, Empty, Fab, Icons, Loading, PageHeader } from './kit';
import { PlanMenu, TRAINING_TEXTS, usePlanDay } from './Plans';
import { SetCircles } from './SessionSheet';
import { ShareButton } from './Transfer';
import { restLine } from './WorkoutCard';

/** The dialog that adds an exercise, filled in with one of the plan. */
const EditExercise = ({ exercise, ...actions }: {
  exercise: PlannedExercise; onSubmit: (exercise: ExercisePlan) => void; onDelete: () => void; onClose: () => void;
}) => {
  const { repos } = useContainer();
  const { catalogId } = exercise;
  const info = useAsync(async () => (catalogId ? await repos.exercises.get(catalogId) ?? null : null), [catalogId]);
  return <ExerciseSetupDialog exercise={info.state === 'ready' ? info.value : null} current={exercise} {...actions} />;
};

const PlanBody = ({ plan }: { plan: TrainingPlan }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const days = daysOf(plan.recurrence);
  const [day, setDay] = usePlanDay(days);
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'delete'; exercise: PlannedExercise } | null>(null);
  const close = () => setDialog(null);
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

      {session.length > 0 && (
        <section className="card plan-exercises" aria-label="Exercises">
          <ol className="sheet-list">
            {session.map((exercise, index) => {
              const next = exercise.supersetWithNext ? session[index + 1] : undefined;
              return (
                <li key={exercise.id}>
                  <button className="sheet-exercise" onClick={() => setDialog({ kind: 'edit', exercise })}>
                    <span className="grow">
                      <span className="title">{exercise.name}</span>{' '}
                      <span className="small muted">
                        {exercise.notes ? `${exercise.notes} · ` : ''}{setSummary(exercise.sets)}
                        {restLine(exercise) ? ` · Rest ${restLine(exercise)}` : ''}
                      </span>
                      {(exercise.progression || next) && (
                        <span className="chips">
                          {exercise.progression && <span className="chip done">{describeProgression(exercise.progression)}</span>}
                          {next && <span className="chip">Superset with {next.name}</span>}
                        </span>
                      )}
                    </span>{' '}
                    <SetCircles sets={exercise.sets} />
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <Fab label="Add to this workout" actions={[{ label: 'Add exercise', icon: Icons.workout, onSelect: () => navigate(`/exercises/pick?plan=${plan.id}&day=${day}`) }]} />

      {dialog?.kind === 'edit' && (
        <EditExercise exercise={dialog.exercise} onClose={close} onDelete={() => setDialog({ ...dialog, kind: 'delete' })}
          onSubmit={(changed) => save(replacePlannedExercise(plan, dialog.exercise.id, changed))} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title="Delete exercise?" message={`“${dialog.exercise.name}” and its sets will be removed.`} onClose={close}
          onConfirm={() => save(deletePlannedExercise(plan, dialog.exercise.id))} />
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
