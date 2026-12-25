import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import { planDayOn } from '../domain/plan';
import { sessionOn, type PlannedExercise } from '../domain/trainingPlan';
import { startPlannedSession, type TrainingWeek, type TrainingWeekDay } from '../domain/useCases';
import { t } from '../i18n';
import { workoutPath } from './Day';
import { dateTitle, setSummary, setsAndWork } from './format';
import { Icons, Modal, PlayIcon } from './kit';
import { SessionMuscles } from './MuscleMap';
import { restLine } from './WorkoutCard';

/** An exercise's sets at a glance, in two circles: how many × the reps or time of each. */
export const SetCircles = ({ sets }: { sets: PlannedExercise['sets'] }) => {
  const { count, work } = setsAndWork(sets);
  return <><span className="sheet-round">{count}</span>{' '}<span className="muted">×</span>{' '}<span className="sheet-round work">{work}</span></>;
};

/** What can be done with a session now: start or continue today's, a check once it is done, nothing on other days. */
export const SessionAction = ({ week, day, replace = false }: { week: TrainingWeek; day: TrainingWeekDay; replace?: boolean }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const { plan } = week;
  if (day.isCompleted) return <span className="done-mark" role="img" aria-label={t('common.done')}>{Icons.check}</span>;
  if (!day.isToday) return null;
  if (day.workoutId) return <Link className="play" aria-label={t('training.continue', { name: plan.name })} to={workoutPath(day.date, day.workoutId)} replace={replace}><PlayIcon /></Link>;
  return (
    <button className="play" aria-label={t('training.startToday', { name: plan.name })}
      onClick={() => void startPlannedSession(repos, day.date, plan.id).then((id) => id && navigate(workoutPath(day.date, id), { replace }))}>
      <PlayIcon />
    </button>
  );
};

/**
 * One workout of the week, opened from its card: tap an exercise to unfold its notes and see on the
 * body what it trains. Starting it replaces the sheet, so Back does not reopen it.
 */
export const SessionSheet = ({ week, day, onClose }: { week: TrainingWeek; day: TrainingWeekDay; onClose: () => void }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const { plan } = week;
  const exercises = sessionOn(plan, day.date);
  const chosen = exercises.find((e) => e.id === openId);
  const sets = exercises.reduce((n, e) => n + e.sets.length, 0);
  return (
    <Modal title={plan.name} onClose={onClose}>
      <button className="icon-btn round sheet-close" aria-label={t('common.close')} onClick={onClose}>{Icons.close}</button>
      <div className="session-sheet">
        <div className="sheet-scroll">
          <div className="sheet-top">
            <SessionMuscles exercises={chosen?.catalogId ? [chosen] : exercises} />
            <div className="grow">
              <div className="title">{dateTitle(day.date)}</div>
              <div className="small muted">{t('training.exercises', { count: exercises.length })} · {t('training.sets', { count: sets })}</div>
            </div>
            <Link className="icon-btn round" aria-label={t('training.editNamed', { name: plan.name })} to={`/workouts/plan/${plan.id}?day=${planDayOn(plan.recurrence, day.date)}`}>{Icons.pencil}</Link>
          </div>
          <ol className="sheet-list">
            {exercises.map((e, i) => {
              const open = e.id === openId;
              return (
                <li key={e.id} className={open ? 'open' : ''}>
                  <button className="sheet-exercise" aria-expanded={open} onClick={() => setOpenId(open ? null : e.id)}>
                    <span className="grow title">{e.name}</span>{' '}
                    <SetCircles sets={e.sets} />
                  </button>
                  {open && (
                    <div className="sheet-detail">
                      <p>{e.notes || <span className="muted">{t('training.noNotes')}</span>}</p>
                      <p className="small muted">{setSummary(e.sets)}{restLine(e) ? ` · ${t('training.rest', { rests: restLine(e) })}` : ''}</p>
                      {e.supersetWithNext && exercises[i + 1] && <p className="small muted">{t('training.supersetWith', { names: exercises[i + 1]!.name })}</p>}
                      {e.catalogId && <Link className="small" to={`/exercises/${encodeURIComponent(e.catalogId)}`}>{t('training.howTo')}</Link>}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="sheet-foot"><SessionAction week={week} day={day} replace /></div>
      </div>
    </Modal>
  );
};
