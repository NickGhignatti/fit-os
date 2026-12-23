import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { MUSCLES } from '../domain/catalog';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import type { WidgetSize } from '../domain/profile';
import { groupByExercise } from '../domain/progress';
import { combine } from '../domain/stream';
import { FIRST_DAY, resultsOf, setsPerMuscle, trainingStats, volumeOf, volumePerWeek, withResults } from '../domain/trainingHistory';
import { observeDayAgenda, type TrainingWeek } from '../domain/useCases';
import { doneSetsOf, elapsedOn, stopwatchOf, type Workout } from '../domain/workout';
import { workoutPath } from './Day';
import { MUSCLE_LABEL, dateTitle, describeEntry, formatVolume, relativeDay, shortDayName } from './format';
import { Icons, ProgressRing } from './kit';
import { MuscleMap, levelsBySets, useMuscleLookup } from './MuscleMap';
import { stepOf } from './TrainingOverview';
import { MiniBars, NumberWidget, WidgetCard, type WidgetKind } from './Widgets';

const useWorkouts = (from: LocalDate, to: LocalDate): readonly Workout[] | undefined =>
  useStream((c) => c.repos.workouts.observeWorkoutsBetween(from, to), [from, to]);

const CIRCLE_RADIUS = 17;
const CIRCLE_LENGTH = 2 * Math.PI * CIRCLE_RADIUS;

/** A day of training as a circle that fills with its sets, and turns solid with a check once all are done. */
const DayCircle = ({ ratio, completed }: { ratio: number; completed: boolean }) => (
  <svg className={`day-circle ${completed ? 'completed' : ''}`} viewBox="0 0 40 40" aria-hidden="true">
    <circle className="ring-track" cx="20" cy="20" r={CIRCLE_RADIUS} />
    {ratio > 0 && !completed && (
      <circle className="ring-fill" cx="20" cy="20" r={CIRCLE_RADIUS} transform="rotate(-90 20 20)" strokeDasharray={CIRCLE_LENGTH} strokeDashoffset={CIRCLE_LENGTH * (1 - ratio)} />
    )}
    {completed && <path d="m13 20.5 5 5 9.5-10.5" />}
  </svg>
);

/** This week's training over every active plan: a circle per day, or one for the whole week when half-width. */
const WeekWidget = ({ weeks, date, size }: { weeks: readonly TrainingWeek[]; date: LocalDate; size: WidgetSize }) => {
  const done = weeks.reduce((n, w) => n + w.completedCount, 0);
  const total = weeks.reduce((n, w) => n + w.days.length, 0);
  const caption = `${done} of ${total} sessions`;
  if (size === 'half') {
    return (
      <WidgetCard title="Training week">
        <Link className="widget-big-ring" to="/workouts" aria-label={caption}><ProgressRing value={done} max={total} /></Link>
        <span className="small muted">{caption}</span>
      </WidgetCard>
    );
  }
  const monday = mondayOnOrBefore(date);
  return (
    <WidgetCard title="Training week" aside={<span className="small muted">{caption}</span>}>
      <div className="day-circles">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => {
          const sessions = weeks.flatMap((w) => w.days.filter((x) => x.date === d));
          const sets = sessions.reduce((n, s) => n + s.sets.total, 0);
          const ratio = sets > 0 ? sessions.reduce((n, s) => n + s.sets.done, 0) / sets : 0;
          const completed = sessions.length > 0 && sessions.every((s) => s.isCompleted);
          return (
            <Link key={d} to={`/workouts?date=${d}`} className={d === date ? 'today' : ''}
              aria-label={`${dateTitle(d)}, ${sessions.length === 0 ? 'rest' : completed ? 'completed' : `${Math.round(ratio * 100)}% done`}`}>
              {sessions.length === 0 ? <span className="rest-dot" /> : <DayCircle ratio={ratio} completed={completed} />}
              <span className="small">{shortDayName(weekdayOf(d))[0]}</span>
            </Link>
          );
        })}
      </div>
    </WidgetCard>
  );
};

/** The body coloured by the sets each muscle got since Monday. */
const MusclesWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(mondayOnOrBefore(date), date), [date]);
  const library = useMuscleLookup();
  const sets = workouts && library ? setsPerMuscle(workouts, library) : new Map<never, number>();
  const [most] = [...sets].sort((a, b) => b[1] - a[1]);
  return (
    <WidgetCard title="Muscles this week">
      <MuscleMap levels={levelsBySets(sets)} label="Sets per muscle this week" />
      <span className="small muted">{most ? `Most: ${MUSCLE_LABEL[most[0]]}` : 'Nothing trained yet'}</span>
    </WidgetCard>
  );
};

/** Weeks in a row with training. */
const StreakWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), [date]);
  const streak = workouts ? trainingStats(workouts, date).streak : 0;
  return (
    <WidgetCard title="Streak">
      <div className={`streak ${streak > 0 ? 'on' : ''}`}>{Icons.flame}<b>{streak}</b></div>
      <span className="small muted">{streak === 0 ? 'Train this week to start one' : `${streak === 1 ? 'week' : 'weeks'} in a row`}</span>
    </WidgetCard>
  );
};

const CELL = 12;
const PITCH = 15;

/** The last weeks as a grid, a column per week, greener with more sets done. */
const ActivityWidget = ({ date, size }: { date: LocalDate; size: WidgetSize }) => {
  const weeks = size === 'full' ? 22 : 9;
  const first = addDays(mondayOnOrBefore(date), -7 * (weeks - 1));
  const workouts = useWorkouts(first, date) ?? [];
  const sets = new Map<LocalDate, number>();
  for (const w of workouts) sets.set(w.date, (sets.get(w.date) ?? 0) + doneSetsOf(w));
  const trained = [...sets.values()].filter((n) => n > 0).length;
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i)).filter((d) => d <= date);
  return (
    <WidgetCard title="Activity">
      <svg className="activity widget-activity" viewBox={`0 0 ${weeks * PITCH - PITCH + CELL} ${7 * PITCH - PITCH + CELL}`} aria-hidden="true">
        {days.map((d, i) => <rect key={d} className={`step-${stepOf(sets.get(d) ?? 0)}`} x={Math.floor(i / 7) * PITCH} y={(i % 7) * PITCH} width={CELL} height={CELL} rx="3" />)}
      </svg>
      <span className="small muted">{trained} {trained === 1 ? 'day' : 'days'} in {weeks} weeks</span>
    </WidgetCard>
  );
};

const VOLUME_WEEKS = 6;

/** Kilograms lifted this week, next to the weeks before. */
const VolumeWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useWorkouts(addDays(mondayOnOrBefore(date), -7 * (VOLUME_WEEKS - 1)), date) ?? [];
  const weeks = volumePerWeek(workouts, date, VOLUME_WEEKS);
  return (
    <WidgetCard title="Weight lifted">
      <div><span className="widget-number">{formatVolume(weeks.at(-1)!.kg)}</span><br /><span className="small muted">this week</span></div>
      <MiniBars label={`Weight lifted in the last ${VOLUME_WEEKS} weeks: ${weeks.map((w) => formatVolume(w.kg)).join(', ')}`}
        bars={weeks.map((w, i) => ({ key: w.monday, value: w.kg, text: String(Number(w.monday.slice(8))), now: i === weeks.length - 1 }))} />
    </WidgetCard>
  );
};

const MonthWidget = ({ date }: { date: LocalDate }) => {
  const lastMonth = addDays(`${date.slice(0, 7)}-01`, -1);
  const workouts = useWorkouts(`${lastMonth.slice(0, 7)}-01`, date) ?? [];
  const count = trainingStats(workouts, date).thisMonth;
  return <NumberWidget title="This month" value={String(count)} caption={`${count === 1 ? 'workout' : 'workouts'} · ${trainingStats(workouts, lastMonth).thisMonth} last month`} />;
};

/** Time on the stopwatch of this week's workouts. */
const TimeWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useWorkouts(mondayOnOrBefore(date), date) ?? [];
  const minutes = Math.floor(workouts.reduce((ms, w) => ms + elapsedOn(stopwatchOf(w), Date.now()), 0) / 60_000);
  return <NumberWidget title="Time trained" value={minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`} caption="this week" />;
};

const LastWorkoutWidget = ({ date }: { date: LocalDate }) => {
  const last = useWorkouts(FIRST_DAY, date)?.filter((w) => doneSetsOf(w) > 0).reduce<Workout | undefined>((a, w) => (a && a.date > w.date ? a : w), undefined);
  return (
    <WidgetCard title="Last workout">
      {last ? (
        <>
          <Link className="widget-title" to={workoutPath(last.date, last.id)}>{last.title}</Link>
          <span className="small muted">{relativeDay(last.date, date)}<br />{doneSetsOf(last)} {doneSetsOf(last) === 1 ? 'set' : 'sets'}{volumeOf(last) > 0 && ` · ${formatVolume(volumeOf(last))}`}</span>
        </>
      ) : <span className="small muted">Your last workout will show here.</span>}
    </WidgetCard>
  );
};

const TomorrowWidget = ({ date }: { date: LocalDate }) => {
  const agenda = useStream((c) => observeDayAgenda(c.repos, addDays(date, 1)), [date]);
  const sessions = agenda?.pendingSessions ?? [];
  return (
    <WidgetCard title="Tomorrow">
      {agenda && sessions.length === 0 && <><span className="widget-title">Rest day</span><span className="small muted">Nothing planned</span></>}
      {sessions.map((s) => (
        <span key={s.planId}><span className="widget-title">{s.title}</span><br /><span className="small muted">{s.exercises.length} {s.exercises.length === 1 ? 'exercise' : 'exercises'}</span></span>
      ))}
    </WidgetCard>
  );
};

const SHOWN_BESTS = 3;

/** The personal bests reached most recently. */
const BestsWidget = ({ date }: { date: LocalDate }) => {
  const entries = useStream((c) => combine([c.repos.progress.observeAll(), c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date)], (logged, workouts) => withResults(logged, resultsOf(workouts))), [date]);
  const bests = groupByExercise(entries ?? []).flatMap((e) => e.bests).sort((a, b) => b.date.localeCompare(a.date)).slice(0, SHOWN_BESTS);
  return (
    <WidgetCard title="Latest bests" aside={<Link className="small" to="/workouts?tab=progress">All</Link>}>
      {bests.length === 0 && <span className="small muted">Your personal bests will show here.</span>}
      <ul className="widget-list">
        {bests.map((b) => <li key={`${b.metric} ${b.exerciseKey}`}><span>{b.exerciseName}</span><b>{describeEntry(b)}</b></li>)}
      </ul>
    </WidgetCard>
  );
};

const SHOWN_MUSCLES = { half: 4, full: 8 } as const;

/** The muscles that got no set in the last 7 days. */
const UntrainedWidget = ({ date, size }: { date: LocalDate; size: WidgetSize }) => {
  const workouts = useWorkouts(addDays(date, -6), date);
  const library = useMuscleLookup();
  const trained = workouts && library && setsPerMuscle(workouts, library);
  const left = trained ? MUSCLES.filter((m) => !trained.has(m)) : [];
  const hidden = left.length - SHOWN_MUSCLES[size];
  return (
    <WidgetCard title="Left to train">
      <span className="chips">{left.slice(0, SHOWN_MUSCLES[size]).map((m) => <span key={m} className="chip">{MUSCLE_LABEL[m]}</span>)}{hidden > 0 && <span className="chip">+{hidden}</span>}</span>
      <span className="small muted">{trained && left.length === 0 ? 'Every muscle trained in 7 days' : 'No sets in the last 7 days'}</span>
    </WidgetCard>
  );
};

export const trainingWidgets = (weeks: readonly TrainingWeek[], date: LocalDate): WidgetKind[] => [
  {
    id: 'progress', group: 'Training', title: 'Training week', description: 'A circle for each day, filling up as you train', sizes: ['full', 'half'],
    render: (size) => (weeks.length > 0 ? <WeekWidget weeks={weeks} date={date} size={size} /> : null),
  },
  { id: 'muscles', group: 'Training', title: 'Muscles this week', description: 'The body coloured by what you trained since Monday', sizes: ['half', 'full'], render: () => <MusclesWidget date={date} /> },
  { id: 'untrained', group: 'Training', title: 'Left to train', description: 'The muscles with no sets in the last 7 days', sizes: ['half', 'full'], render: (size) => <UntrainedWidget date={date} size={size} /> },
  { id: 'streak', group: 'Training', title: 'Streak', description: 'Weeks in a row with training', sizes: ['half', 'full'], render: () => <StreakWidget date={date} /> },
  { id: 'activity', group: 'Training', title: 'Activity', description: 'The last weeks as a grid, greener with more sets', sizes: ['full', 'half'], render: (size) => <ActivityWidget date={date} size={size} /> },
  { id: 'volume', group: 'Training', title: 'Weight lifted', description: 'The kilograms you moved, week by week', sizes: ['half', 'full'], render: () => <VolumeWidget date={date} /> },
  { id: 'month', group: 'Training', title: 'This month', description: 'Your workouts, next to last month’s', sizes: ['half', 'full'], render: () => <MonthWidget date={date} /> },
  { id: 'time', group: 'Training', title: 'Time trained', description: 'The time on your stopwatch this week', sizes: ['half', 'full'], render: () => <TimeWidget date={date} /> },
  { id: 'lastWorkout', group: 'Training', title: 'Last workout', description: 'What you did last time, one tap away', sizes: ['half', 'full'], render: () => <LastWorkoutWidget date={date} /> },
  { id: 'tomorrow', group: 'Training', title: 'Tomorrow', description: 'What your workouts have in store', sizes: ['half', 'full'], render: () => <TomorrowWidget date={date} /> },
  { id: 'bests', group: 'Training', title: 'Latest bests', description: 'The personal bests you reached last', sizes: ['full', 'half'], render: () => <BestsWidget date={date} /> },
];
