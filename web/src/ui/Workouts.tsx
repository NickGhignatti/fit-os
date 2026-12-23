import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { newTrainingPlan } from '../domain/edit';
import { weekdayOf, type LocalDate } from '../domain/plan';
import { sessionOn, sessionOnDay, trainingDays, type TrainingPlan } from '../domain/trainingPlan';
import { observeTrainingWeeks, type TrainingWeek, type TrainingWeekDay } from '../domain/useCases';
import { ExerciseBrowser } from './Exercises';
import { WEEKDAYS, setSummary, shortDayName, today } from './format';
import { Carousel, Empty, Fab, Icons, Loading, Modal, PageHeader, type FabAction } from './kit';
import { SessionMuscles } from './MuscleMap';
import { PlanRows, TRAINING_TEXTS, usePlanCreation } from './Plans';
import { AddEntryDialog, ProgressTab } from './Progress';
import { useCreateWithAiAction } from './AiPlan';
import { SessionAction, SessionSheet } from './SessionSheet';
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

/** Exercises a card shows before the rest fold away behind its dots. */
const SHOWN_ROWS = 3;

/** One plan's session on one day of the week. Tapping the card opens it in a sheet; today's has a play button. */
const SessionCard = ({ week, day }: { week: TrainingWeek; day: TrainingWeekDay }) => {
  const [open, setOpen] = useState(false);
  const { plan } = week;
  const exercises = sessionOn(plan, day.date);
  const hidden = exercises.length - SHOWN_ROWS;
  return (
    <section className="card week-card" aria-label={plan.name}>
      <div className="meal-head">
        <Link className="grow meal-name card-link" to={`/workouts?plan=${plan.id}&date=${day.date}`}>{plan.name}</Link>
        <SessionMuscles exercises={exercises} />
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
        <SessionAction week={week} day={day} />
      </div>
    </section>
  );
};

/**
 * The training days of this week, swiped through and opening on [start], or else on today (or the
 * next day with training), each with one card per active plan that trains that day.
 */
const WeekCarousel = ({ weeks, date, start }: { weeks: readonly TrainingWeek[]; date: LocalDate; start: LocalDate | null }) => {
  const days = [...new Set(weeks.flatMap((w) => w.days.map((d) => d.date)))].sort();
  const next = days.findIndex((d) => d >= date);
  const [slide, setSlide] = useState(() => (start && days.includes(start) ? days.indexOf(start) : null));
  if (days.length === 0) return <Empty>Nothing planned this week.<br />Add exercises to an active workout.</Empty>;
  const index = Math.min(slide ?? (next === -1 ? days.length - 1 : next), days.length - 1);

  return (
    <Carousel label="Training days" titles={days.map((d) => `${shortDayName(weekdayOf(d))}\n${Number(d.slice(8))}`)} index={index} onIndex={setSlide}>
      {days.map((d) => (
        <section key={d} className="week-day" aria-label={WEEKDAYS[weekdayOf(d) - 1]}>
          {weeks.flatMap((week) => week.days.filter((x) => x.date === d).map((day) => (
            <SessionCard key={week.plan.id} week={week} day={day} />
          )))}
        </section>
      ))}
    </Carousel>
  );
};

export const Workouts = () => {
  const [params] = useSearchParams();
  const tab = params.get('tab');
  const date = today();
  const navigate = useNavigate();
  const { repos, community } = useContainer();
  const plans = useStream((c) => c.repos.trainingPlans.observePlans());
  const weeks = useStream((c) => observeTrainingWeeks(c.repos, date), [date]);
  const [open, setOpen] = useState<'list' | 'add' | 'record' | null>(null);
  const close = () => setOpen(null);
  const href = (p: TrainingPlan) => `/workouts/plan/${p.id}`;
  const [create, creating] = usePlanCreation({ repo: repos.trainingPlans, texts: TRAINING_TEXTS, icon: Icons.workout, create: newTrainingPlan, href });
  const [importFile, importing] = useImportFileAction();
  const [receive, receiving] = useReceiveAction();
  const [withAi, writingWithAi] = useCreateWithAiAction();
  // Active ones first, then by name: the list is mostly for switching plans on and off.
  const sorted = [...(plans ?? [])].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));

  if (tab === 'library') return <><PageHeader back title="Library" /><ExerciseBrowser /></>;
  // "records" is the old name of progress, kept so saved links still open it.
  if (tab === 'progress' || tab === 'records') return <><PageHeader back title="Progress" /><ProgressTab /></>;

  const waysToAdd: FabAction[] = [
    create, withAi, importFile, receive,
    ...(community ? [{ label: 'Community workouts', icon: Icons.community, onSelect: () => navigate('/community') }] : []),
  ];
  // The open card lives in the address, so the phone's Back button closes it.
  const openWeek = weeks?.find((w) => w.plan.id === params.get('plan'));
  const openDay = openWeek?.days.find((d) => d.date === params.get('date'));
  return (
    <>
      <h1 className="sr-only">Workouts</h1>
      {weeks === undefined ? (
        <Loading />
      ) : weeks.length === 0 ? (
        <Empty>
          No active workout.<br />
          Open <button className="link" onClick={() => setOpen('list')}>your workouts</button> to switch one on, or <button className="link" onClick={() => setOpen('add')}>add a new one</button>.
        </Empty>
      ) : (
        <section className="training-week" aria-label="This week">
          <WeekCarousel weeks={weeks} date={date} start={params.get('date')} />
        </section>
      )}
      <Fab label="Workout actions" icon={Icons.grid} actions={[
        { label: 'Library', icon: Icons.search, onSelect: () => navigate('/workouts?tab=library') },
        { label: 'Save a record', short: 'Record', icon: Icons.record, onSelect: () => setOpen('record') },
        { label: 'Progress', icon: Icons.flame, onSelect: () => navigate('/workouts?tab=progress') },
        { label: 'Your workouts', short: 'Workouts', icon: Icons.list, onSelect: () => setOpen('list') },
        { label: 'Add a workout', short: 'Add', icon: Icons.workout, onSelect: () => setOpen('add') },
      ]} />
      {openWeek && openDay && <SessionSheet week={openWeek} day={openDay} onClose={() => navigate(-1)} />}
      {open === 'record' && <AddEntryDialog onClose={close} />}
      {open === 'add' && (
        <Modal title="Add a workout" onClose={close}>
          <div className="stack">
            {waysToAdd.map((a) => (
              <button key={a.label} className="menu-item with-icon" disabled={a.disabled} onClick={() => { close(); a.onSelect(); }}>{a.icon}{a.label}</button>
            ))}
          </div>
        </Modal>
      )}
      {open === 'list' && (
        <Modal title="Your workouts" onClose={close}>
          {sorted.length === 0
            ? <p className="muted">No workouts yet. <button className="link" onClick={() => setOpen('add')}>Add one</button></p>
            : <PlanRows plans={sorted} repo={repos.trainingPlans} texts={TRAINING_TEXTS} summary={(p) => `${p.recurrence === 'daily' ? 'Daily' : 'Weekly'} · ${trainingSummary(p)}`} href={href} onOpen={close} />}
        </Modal>
      )}
      {creating}
      {importing}
      {receiving}
      {writingWithAi}
    </>
  );
};
