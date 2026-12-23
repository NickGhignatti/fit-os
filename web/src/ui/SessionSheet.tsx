import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import { planDayOn } from '../domain/plan';
import { sessionOn } from '../domain/trainingPlan';
import { startPlannedSession, type TrainingWeek, type TrainingWeekDay } from '../domain/useCases';
import { kindOf } from '../domain/workout';
import { KIND_LABEL, dateTitle, formatKg, setSummary, setWork } from './format';
import { Icons, Modal, PlayIcon } from './kit';
import { SessionMuscles } from './MuscleMap';
import { restLine } from './WorkoutCard';

/** What can be done with a session now: start or continue today's, a check once it is done, nothing on other days. */
export const SessionAction = ({ week, day, replace = false }: { week: TrainingWeek; day: TrainingWeekDay; replace?: boolean }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const { plan } = week;
  const page = `/day/${day.date}`;
  if (day.isCompleted) return <span className="done-mark" role="img" aria-label="Done">{Icons.check}</span>;
  if (!day.isToday) return null;
  if (!week.hasPendingSessionToday) return <Link className="play" aria-label={`Continue ${plan.name}`} to={page} replace={replace}><PlayIcon /></Link>;
  return (
    <button className="play" aria-label={`Start today's session of ${plan.name}`}
      onClick={() => void startPlannedSession(repos, day.date, plan.id).then(() => navigate(page, { replace }))}>
      <PlayIcon />
    </button>
  );
};

/**
 * One workout of the week, opened from its card: tap an exercise to unfold its sets and see on the
 * body what it trains. Leaving for the day replaces the sheet, so Back does not reopen it.
 */
export const SessionSheet = ({ week, day, onClose }: { week: TrainingWeek; day: TrainingWeekDay; onClose: () => void }) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const { plan } = week;
  const exercises = sessionOn(plan, day.date);
  const chosen = exercises.find((e) => e.id === openId);
  const sets = exercises.reduce((n, e) => n + e.sets.length, 0);
  return (
    <Modal title={plan.name} onClose={onClose}>
      <button className="icon-btn round sheet-close" aria-label="Close" onClick={onClose}>{Icons.close}</button>
      <div className="session-sheet">
        <div className="sheet-scroll">
          <div className="sheet-top">
            <SessionMuscles exercises={chosen?.catalogId ? [chosen] : exercises} />
            <div>
              <div className="title">{dateTitle(day.date)}</div>
              <div className="small muted">{exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'} · {sets} {sets === 1 ? 'set' : 'sets'}</div>
            </div>
          </div>
          <ol className="sheet-list">
            {exercises.map((e, i) => {
              const open = e.id === openId;
              return (
                <li key={e.id} className={open ? 'open' : ''}>
                  <button className="sheet-exercise" aria-expanded={open} onClick={() => setOpenId(open ? null : e.id)}>
                    <span className="sheet-number" aria-hidden="true">{i + 1}</span>
                    <span className="grow">
                      <span className="title">{e.name}</span>{' '}
                      <span className="small muted">{setSummary(e.sets)}</span>
                    </span>
                    <span className="chevron">{Icons.chevron}</span>
                  </button>
                  {open && (
                    <div className="sheet-detail">
                      <ul className="sheet-sets" aria-label={`Sets of ${e.name}`}>
                        {e.sets.map((s, n) => {
                          const kind = kindOf(s);
                          return (
                            <li key={s.id}>
                              <span className="small muted">{kind ? KIND_LABEL[kind] : `Set ${n + 1}`}</span>{' '}
                              <b>{setWork(s)}{s.seconds == null ? ' reps' : ''}</b>{' '}
                              <span className="small">{s.weight === null ? 'bodyweight' : formatKg(s.weight)}</span>
                            </li>
                          );
                        })}
                      </ul>
                      {restLine(e) && <p className="small muted">Rest {restLine(e)}</p>}
                      {e.supersetWithNext && exercises[i + 1] && <p className="small muted">Superset with {exercises[i + 1]!.name}</p>}
                      {e.notes && <p className="small">{e.notes}</p>}
                      {e.catalogId && <Link className="small" to={`/exercises/${encodeURIComponent(e.catalogId)}`}>How to do it</Link>}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <div className="sheet-foot">
          <Link className="sheet-link" to={`/workouts/plan/${plan.id}?day=${planDayOn(plan.recurrence, day.date)}`}>{Icons.pencil}Edit</Link>
          <Link className="sheet-link" to={`/day/${day.date}`} replace>{Icons.calendar}Open day</Link>
          <SessionAction week={week} day={day} replace />
        </div>
      </div>
    </Modal>
  );
};
