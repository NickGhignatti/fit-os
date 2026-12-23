import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { newTrainingPlan } from '../domain/edit';
import { weekdayOf, type LocalDate } from '../domain/plan';
import { sessionOn, sessionOnDay, trainingDays, type TrainingPlan } from '../domain/trainingPlan';
import { observeTrainingWeeks, startPlannedSession, type TrainingWeek, type TrainingWeekDay } from '../domain/useCases';
import { CommunityButton } from './Community';
import { ExerciseBrowser } from './Exercises';
import { WEEKDAYS, dateTitle, setSummary, shortDayName, today } from './format';
import { Carousel, Empty, Fab, Icons, Loading, Modal, PageHeader, PlayIcon, Segmented } from './kit';
import { SessionMuscles } from './MuscleMap';
import { PlanRows, TRAINING_TEXTS, usePlanCreation } from './Plans';
import { ProgressTab } from './Progress';
import { useCreateWithAiAction } from './AiPlan';
import { useImportFileAction, useReceiveAction } from './Transfer';

export const trainingSummary = (plan: TrainingPlan): string => {
  const days = trainingDays(plan);
  if (days.length === 0) return 'No exercises yet';
  if (plan.recurrence === 'daily') {
    const count = sessionOnDay(plan, 0).length;
    return `${count} ${count === 1 ? 'exercise' : 'exercises'}`;
  }
  return days.map(shortDayName).join(' · ');
};

type Tab = 'plans' | 'library' | 'progress';

/** Exercises a card shows before the rest fold away behind its dots. */
const SHOWN_ROWS = 3;

const percent = (done: number, total: number) => (total > 0 ? Math.round(Math.min(done / total, 1) * 100) : 0);

/** One plan's session on one day of the week. Tapping the card opens the day; today's has a play button. */
const SessionCard = ({ week, day, date }: { week: TrainingWeek; day: TrainingWeekDay; date: LocalDate }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { plan } = week;
  const { sets, isCompleted, isToday } = day;
  const exercises = sessionOn(plan, day.date);
  const hidden = exercises.length - SHOWN_ROWS;
  const pending = isToday && week.hasPendingSessionToday;
  const status = isCompleted ? 'Done' : pending ? 'Up next' : isToday ? 'In progress' : day.date < date ? 'Missed' : 'Coming up';
  return (
    <section className="card week-card" aria-label={plan.name}>
      <div className="meal-head">
        <div className="grow">
          <div className={`eyebrow ${isToday ? 'next' : ''}`}>{status}</div>
          <Link className="meal-name card-link" to={`/day/${day.date}`}>{plan.name}</Link>
        </div>
        <SessionMuscles exercises={exercises} />
        <div className="meal-kcal">
          <b>{isCompleted ? '✓' : `${percent(sets.done, sets.total)}%`}</b>
          <span className="small muted">{sets.done}/{sets.total} sets</span>
        </div>
      </div>
      {(open ? exercises : exercises.slice(0, SHOWN_ROWS)).map((e) => (
        <div key={e.id} className="exercise-row"><span>{e.name}</span><span className="muted">{setSummary(e.sets)}</span></div>
      ))}
      <div className="week-foot">
        {hidden > 0 && (
          <button className="more-btn" aria-expanded={open} aria-label={open ? 'Show fewer exercises' : `Show ${hidden} more exercises`}
            onClick={() => setOpen(!open)}>
            {open ? 'Show less' : '•••'}
          </button>
        )}
        {pending ? (
          <button className="play" aria-label={`Start today's session of ${plan.name}`}
            onClick={() => void startPlannedSession(repos, date, plan.id).then(() => navigate(`/day/${date}`))}>
            <PlayIcon />
          </button>
        ) : isToday && !isCompleted ? (
          <Link className="play" aria-label={`Continue ${plan.name}`} to={`/day/${date}`}><PlayIcon /></Link>
        ) : null}
      </div>
    </section>
  );
};

/**
 * The training days of this week, swiped through and opening on today (or the next day with
 * training), each with one card per active plan that trains that day.
 */
const WeekCarousel = ({ weeks, date }: { weeks: readonly TrainingWeek[]; date: LocalDate }) => {
  const days = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.date)))].sort();
  const next = days.findIndex((d) => d >= date);
  const [slide, setSlide] = useState<number | null>(null);
  if (days.length === 0) return <Empty>Nothing planned this week.<br />Add exercises to an active workout.</Empty>;
  const index = Math.min(slide ?? (next === -1 ? days.length - 1 : next), days.length - 1);

  return (
    <Carousel label="Training days" titles={days.map((d) => shortDayName(weekdayOf(d)))} index={index} onIndex={setSlide}>
      {days.map((d) => (
        <section key={d} className="week-day" aria-label={WEEKDAYS[weekdayOf(d) - 1]}>
          <div className="eyebrow">{d === date ? 'Today · ' : ''}{dateTitle(d)}</div>
          {weeks.flatMap((week) => week.days.filter((x) => x.date === d).map((day) => (
            <SessionCard key={week.plan.id} week={week} day={day} date={date} />
          )))}
        </section>
      ))}
    </Carousel>
  );
};

export const Workouts = () => {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  // "records" is the tab's old name, kept so saved links still open it.
  const tab: Tab = requested === 'library' || requested === 'progress' ? requested : requested === 'records' ? 'progress' : 'plans';
  const date = today();
  const { repos } = useContainer();
  const plans = useStream((c) => c.repos.trainingPlans.observePlans());
  const weeks = useStream((c) => observeTrainingWeeks(c.repos, date), [date]);
  const [listing, setListing] = useState(false);
  const href = (p: TrainingPlan) => `/workouts/plan/${p.id}`;
  const [create, creating] = usePlanCreation({ repo: repos.trainingPlans, texts: TRAINING_TEXTS, icon: Icons.workout, create: newTrainingPlan, href });
  const [importFile, importing] = useImportFileAction();
  const [receive, receiving] = useReceiveAction();
  const [withAi, writingWithAi] = useCreateWithAiAction();
  const week = (weeks ?? []).reduce((n, w) => ({ done: n.done + w.completedCount, total: n.total + w.days.length }), { done: 0, total: 0 });
  // Active ones first, then by name: the list is mostly for switching plans on and off.
  const sorted = [...(plans ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader title="Workouts" actions={<>
        <CommunityButton label="Community workouts" />
        <button className="icon-btn count-btn" aria-label="All workouts" onClick={() => setListing(true)}>
          {Icons.list}{plans && plans.length > 0 && <span className="count" aria-hidden="true">{plans.length}</span>}
        </button>
      </>} />
      <Segmented<Tab> label="Workouts" value={tab} onChange={(t) => setParams(t === 'plans' ? {} : { tab: t }, { replace: true })}
        options={[{ value: 'plans', label: 'This week' }, { value: 'library', label: 'Library' }, { value: 'progress', label: 'Progress' }]} />
      {tab === 'library' ? (
        <ExerciseBrowser />
      ) : tab === 'progress' ? (
        <ProgressTab />
      ) : weeks === undefined ? (
        <Loading />
      ) : weeks.length === 0 ? (
        <Empty>
          No active workout.<br />
          Open <button className="link" onClick={() => setListing(true)}>all workouts</button> to switch one on, or tap + to create one.
        </Empty>
      ) : (
        <section aria-label="This week">
          <div className="section-head">
            <h2>{weeks.map((w) => w.plan.name).join(' · ')}</h2>
            <span className="small muted">{week.done} of {week.total} done</span>
          </div>
          <WeekCarousel weeks={weeks} date={date} />
        </section>
      )}
      {tab === 'plans' && <Fab label="Add a workout" actions={[create, withAi, importFile, receive]} />}
      {listing && (
        <Modal title="Your workouts" onClose={() => setListing(false)}>
          {sorted.length === 0
            ? <p className="muted">No workouts yet. Tap + to create one.</p>
            : <PlanRows plans={sorted} repo={repos.trainingPlans} texts={TRAINING_TEXTS} summary={trainingSummary} href={href} onOpen={() => setListing(false)} />}
        </Modal>
      )}
      {creating}
      {importing}
      {receiving}
      {writingWithAi}
    </>
  );
};
