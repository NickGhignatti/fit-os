import { useState } from 'react';
import { Trans } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { copySession, deletePlannedExercise, replacePlannedExercise } from '../domain/edit';
import { EVERY_DAY, daysOf, type PlanDay, type Weekday } from '../domain/plan';
import { daysToSync, sessionOnDay, trainingDays, type PlannedExercise, type TrainingPlan } from '../domain/trainingPlan';
import type { ExercisePlan } from '../domain/workout';
import { t } from '../i18n';
import { ExerciseSetupDialog } from './Exercises';
import { dayInText, dayName, describeProgression, setSummary } from './format';
import { useAsync, useToast } from './hooks';
import { ConfirmDialog, Empty, Fab, Icons, Loading, Modal, PageHeader } from './kit';
import { SessionMuscles } from './MuscleMap';
import { PlanMenu, TRAINING_TEXTS } from './Plans';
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

/** The exercises of one day of the plan, to add to, change and remove. */
const DayBody = ({ plan, day }: { plan: TrainingPlan; day: PlanDay }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'delete'; exercise: PlannedExercise } | null>(null);
  const close = () => setDialog(null);
  const session = sessionOnDay(plan, day);
  const save = (p: TrainingPlan) => void repos.trainingPlans.save(p);

  return (
    <>
      {session.length === 0 && (
        <Empty>
          {day === 0
            ? <Trans i18nKey="plan.emptyDaily" t={t} />
            : <Trans i18nKey="plan.emptyDay" t={t} values={{ day: dayInText(day) }} />}
        </Empty>
      )}

      {session.length > 0 && (
        <section className="card plan-exercises" aria-label={t('plan.exercises')}>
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
                        {restLine(exercise) ? ` · ${t('training.rest', { rests: restLine(exercise) })}` : ''}
                      </span>
                      {(exercise.progression || next) && (
                        <span className="chips">
                          {exercise.progression && <span className="chip done">{describeProgression(exercise.progression)}</span>}
                          {next && <span className="chip">{t('training.supersetWith', { names: next.name })}</span>}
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

      <Fab label={t('plan.addTo')} actions={[{ label: t('training.addExercise'), icon: Icons.workout, onSelect: () => navigate(`/exercises/pick?plan=${plan.id}&day=${day}`) }]} />

      {dialog?.kind === 'edit' && (
        <EditExercise exercise={dialog.exercise} onClose={close} onDelete={() => setDialog({ ...dialog, kind: 'delete' })}
          onSubmit={(changed) => save(replacePlannedExercise(plan, dialog.exercise.id, changed))} />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title={t('training.deleteExercise')} message={t('training.deleteExerciseAbout', { name: dialog.exercise.name })} onClose={close}
          onConfirm={() => save(deletePlannedExercise(plan, dialog.exercise.id))} />
      )}
    </>
  );
};

/** Makes the other days with this same workout match [day] again; nothing when they already do. */
const SyncDays = ({ plan, day }: { plan: TrainingPlan; day: Weekday }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const others = daysToSync(plan, day).filter((d) => d !== 0);
  const names = others.map(dayInText).join(` ${t('plan.and')} `);
  if (others.length === 0) return null;
  return (
    <>
      <button className="icon-btn" aria-label={t('plan.syncDays', { days: names })} onClick={() => setAsking(true)}>{Icons.sync}</button>
      {asking && (
        <ConfirmDialog title={t('plan.syncTitle', { days: names })} confirmLabel={t('plan.sync')} danger={false} onClose={() => setAsking(false)}
          message={t('plan.syncAbout', { days: names, day: dayInText(day) })}
          onConfirm={() => void repos.trainingPlans.save(copySession(plan, day, others)).then(() => toast(t('plan.synced', { days: names, day: dayInText(day) })))} />
      )}
    </>
  );
};

/** A weekly plan at a glance: a card per training day, which opens to be edited on its own. */
const WeekBody = ({ plan }: { plan: TrainingPlan }) => {
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const days = trainingDays(plan);
  const restDays = daysOf(plan.recurrence).filter((d) => !days.includes(d));
  return (
    <>
      {days.length === 0 && <Empty><Trans i18nKey="plan.emptyWeek" t={t} /></Empty>}
      {days.map((d) => (
        <section key={d} className="card week-card" aria-label={dayName(d)}>
          <div className="row">
            <div className="grow">
              <Link className="meal-name card-link" to={`?day=${d}`}>{dayName(d)}</Link>
              <div className="small muted">{sessionOnDay(plan, d).map((e) => e.name).join(' · ')}</div>
            </div>
            <SessionMuscles exercises={sessionOnDay(plan, d)} />
          </div>
        </section>
      ))}
      {restDays.length > 0 && <Fab label={t('plan.addTo')} actions={[{ label: t('plan.addDay'), icon: Icons.calendar, onSelect: () => setAdding(true) }]} />}
      {adding && (
        <Modal title={t('plan.addDay')} onClose={() => setAdding(false)}>
          <div className="tiles">
            {restDays.map((d) => <button key={d} className="menu-item" onClick={() => navigate(`?day=${d}`)}>{dayName(d)}</button>)}
          </div>
        </Modal>
      )}
    </>
  );
};

/** A daily plan's exercises; a weekly plan's days, or with ?day=3 only that day. */
export const TrainingPlanScreen = () => {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const plan = useStream((c) => c.repos.trainingPlans.observePlan(id), [id]);

  if (plan === undefined) return <Loading />;
  if (plan === null) {
    return <Empty>{t('plan.gone')}<br /><button className="link" onClick={() => navigate('/workouts', { replace: true })}>{t('training.backToWorkouts')}</button></Empty>;
  }

  const weekday = plan.recurrence === 'weekly' ? daysOf('weekly').find((d) => d === Number(params.get('day'))) : undefined;
  if (weekday) {
    return (
      <>
        <PageHeader back title={`${plan.name} - ${dayName(weekday)}`} actions={<SyncDays plan={plan} day={weekday} />} />
        <DayBody key={weekday} plan={plan} day={weekday} />
      </>
    );
  }

  return (
    <>
      <PageHeader back title={plan.name} subtitle={`${t(`plan.${plan.recurrence}`)}${plan.isActive ? ` · ${t('plan.active')}` : ''}`}
        actions={<>
          <ShareButton kind="training_plan" data={plan} title={plan.name} />
          <PlanMenu plan={plan} repo={repos.trainingPlans} texts={TRAINING_TEXTS} afterDelete={() => navigate('/workouts', { replace: true })} />
        </>} />
      {plan.recurrence === 'weekly' ? <WeekBody plan={plan} /> : <DayBody plan={plan} day={EVERY_DAY} />}
    </>
  );
};
