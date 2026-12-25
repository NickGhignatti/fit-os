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
import { t } from '../i18n';
import { workoutPath } from './Day';
import { muscleLabel, dateTitle, describeEntry, formatVolume, relativeDay, shortDayName } from './format';
import { Icons, ProgressRing } from './kit';
import { ChallengeWidget } from './Medals';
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
  const caption = t('widgets.sessions', { done, total });
  if (size === 'half') {
    return (
      <WidgetCard title={t('widgets.title.week')}>
        <Link className="widget-big-ring" to="/workouts" aria-label={caption}><ProgressRing value={done} max={total} /></Link>
        <span className="small muted">{caption}</span>
      </WidgetCard>
    );
  }
  const monday = mondayOnOrBefore(date);
  return (
    <WidgetCard title={t('widgets.title.week')} aside={<span className="small muted">{caption}</span>}>
      <div className="day-circles">
        {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((d) => {
          const sessions = weeks.flatMap((w) => w.days.filter((x) => x.date === d));
          const sets = sessions.reduce((n, s) => n + s.sets.total, 0);
          const ratio = sets > 0 ? sessions.reduce((n, s) => n + s.sets.done, 0) / sets : 0;
          const completed = sessions.length > 0 && sessions.every((s) => s.isCompleted);
          return (
            <Link key={d} to={`/workouts?date=${d}`} className={d === date ? 'today' : ''}
              aria-label={`${dateTitle(d)}, ${sessions.length === 0 ? t('widgets.dayRest') : completed ? t('widgets.dayCompleted') : t('widgets.dayDone', { percent: Math.round(ratio * 100) })}`}>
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
    <WidgetCard title={t('widgets.title.muscles')}>
      <MuscleMap levels={levelsBySets(sets)} label={t('widgets.musclesMap')} />
      <span className="small muted">{most ? t('widgets.mostTrained', { muscle: muscleLabel(most[0]) }) : t('widgets.nothingTrained')}</span>
    </WidgetCard>
  );
};

/** Weeks in a row with training. */
const StreakWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), [date]);
  const streak = workouts ? trainingStats(workouts, date).streak : 0;
  return (
    <WidgetCard title={t('widgets.title.streak')}>
      <div className={`streak ${streak > 0 ? 'on' : ''}`}>{Icons.flame}<b>{streak}</b></div>
      <span className="small muted">{streak === 0 ? t('widgets.startStreak') : t('widgets.weeksInARow', { count: streak })}</span>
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
    <WidgetCard title={t('widgets.title.activity')}>
      <svg className="activity widget-activity" viewBox={`0 0 ${weeks * PITCH - PITCH + CELL} ${7 * PITCH - PITCH + CELL}`} aria-hidden="true">
        {days.map((d, i) => <rect key={d} className={`step-${stepOf(sets.get(d) ?? 0)}`} x={Math.floor(i / 7) * PITCH} y={(i % 7) * PITCH} width={CELL} height={CELL} rx="3" />)}
      </svg>
      <span className="small muted">{t('widgets.daysInWeeks', { count: trained, weeks })}</span>
    </WidgetCard>
  );
};

const VOLUME_WEEKS = 6;

/** Kilograms lifted this week, next to the weeks before. */
const VolumeWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useWorkouts(addDays(mondayOnOrBefore(date), -7 * (VOLUME_WEEKS - 1)), date) ?? [];
  const weeks = volumePerWeek(workouts, date, VOLUME_WEEKS);
  return (
    <WidgetCard title={t('widgets.title.volume')}>
      <div><span className="widget-number">{formatVolume(weeks.at(-1)!.kg)}</span><br /><span className="small muted">{t('widgets.thisWeek')}</span></div>
      <MiniBars label={t('widgets.volumeChart', { weeks: VOLUME_WEEKS, volumes: weeks.map((w) => formatVolume(w.kg)).join(', ') })}
        bars={weeks.map((w, i) => ({ key: w.monday, value: w.kg, text: String(Number(w.monday.slice(8))), now: i === weeks.length - 1 }))} />
    </WidgetCard>
  );
};

const MonthWidget = ({ date }: { date: LocalDate }) => {
  const lastMonth = addDays(`${date.slice(0, 7)}-01`, -1);
  const workouts = useWorkouts(`${lastMonth.slice(0, 7)}-01`, date) ?? [];
  const count = trainingStats(workouts, date).thisMonth;
  return <NumberWidget title={t('widgets.title.month')} value={String(count)} caption={t('widgets.monthCaption', { count, last: trainingStats(workouts, lastMonth).thisMonth })} />;
};

/** Time on the stopwatch of this week's workouts. */
const TimeWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useWorkouts(mondayOnOrBefore(date), date) ?? [];
  const minutes = Math.floor(workouts.reduce((ms, w) => ms + elapsedOn(stopwatchOf(w), Date.now()), 0) / 60_000);
  return <NumberWidget title={t('widgets.title.time')} value={minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`} caption={t('widgets.thisWeek')} />;
};

const LastWorkoutWidget = ({ date }: { date: LocalDate }) => {
  const last = useWorkouts(FIRST_DAY, date)?.filter((w) => doneSetsOf(w) > 0).reduce<Workout | undefined>((a, w) => (a && a.date > w.date ? a : w), undefined);
  return (
    <WidgetCard title={t('widgets.title.lastWorkout')}>
      {last ? (
        <>
          <Link className="widget-title" to={workoutPath(last.date, last.id)}>{last.title}</Link>
          <span className="small muted">{relativeDay(last.date, date)}<br />{t('progress.sets', { count: doneSetsOf(last) })}{volumeOf(last) > 0 && ` · ${formatVolume(volumeOf(last))}`}</span>
        </>
      ) : <span className="small muted">{t('widgets.noLastWorkout')}</span>}
    </WidgetCard>
  );
};

const TomorrowWidget = ({ date }: { date: LocalDate }) => {
  const agenda = useStream((c) => observeDayAgenda(c.repos, addDays(date, 1)), [date]);
  const sessions = agenda?.pendingSessions ?? [];
  return (
    <WidgetCard title={t('widgets.title.tomorrow')}>
      {agenda && sessions.length === 0 && <><span className="widget-title">{t('today.restDay')}</span><span className="small muted">{t('widgets.nothingPlanned')}</span></>}
      {sessions.map((s) => (
        <span key={s.planId}><span className="widget-title">{s.title}</span><br /><span className="small muted">{t('widgets.exercises', { count: s.exercises.length })}</span></span>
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
    <WidgetCard title={t('widgets.title.bests')} aside={<Link className="small" to="/workouts?tab=progress">{t('widgets.allBests')}</Link>}>
      {bests.length === 0 && <span className="small muted">{t('widgets.noBests')}</span>}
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
    <WidgetCard title={t('widgets.title.untrained')}>
      <span className="chips">{left.slice(0, SHOWN_MUSCLES[size]).map((m) => <span key={m} className="chip">{muscleLabel(m)}</span>)}{hidden > 0 && <span className="chip">+{hidden}</span>}</span>
      <span className="small muted">{trained && left.length === 0 ? t('widgets.allTrained') : t('widgets.noSets7')}</span>
    </WidgetCard>
  );
};

export const trainingWidgets = (weeks: readonly TrainingWeek[], date: LocalDate): WidgetKind[] => [
  {
    id: 'progress', group: 'Training', title: t('widgets.title.week'), description: t('widgets.about.week'), sizes: ['full', 'half'],
    render: (size) => (weeks.length > 0 ? <WeekWidget weeks={weeks} date={date} size={size} /> : null),
  },
  { id: 'challenge', group: 'Training', title: t('game.challengeTitle'), description: t('widgets.about.challenge'), sizes: ['full', 'half'], render: () => <ChallengeWidget /> },
  { id: 'muscles', group: 'Training', title: t('widgets.title.muscles'), description: t('widgets.about.muscles'), sizes: ['half', 'full'], render: () => <MusclesWidget date={date} /> },
  { id: 'untrained', group: 'Training', title: t('widgets.title.untrained'), description: t('widgets.about.untrained'), sizes: ['half', 'full'], render: (size) => <UntrainedWidget date={date} size={size} /> },
  { id: 'streak', group: 'Training', title: t('widgets.title.streak'), description: t('widgets.about.streak'), sizes: ['half', 'full'], render: () => <StreakWidget date={date} /> },
  { id: 'activity', group: 'Training', title: t('widgets.title.activity'), description: t('widgets.about.activity'), sizes: ['full', 'half'], render: (size) => <ActivityWidget date={date} size={size} /> },
  { id: 'volume', group: 'Training', title: t('widgets.title.volume'), description: t('widgets.about.volume'), sizes: ['half', 'full'], render: () => <VolumeWidget date={date} /> },
  { id: 'month', group: 'Training', title: t('widgets.title.month'), description: t('widgets.about.month'), sizes: ['half', 'full'], render: () => <MonthWidget date={date} /> },
  { id: 'time', group: 'Training', title: t('widgets.title.time'), description: t('widgets.about.time'), sizes: ['half', 'full'], render: () => <TimeWidget date={date} /> },
  { id: 'lastWorkout', group: 'Training', title: t('widgets.title.lastWorkout'), description: t('widgets.about.lastWorkout'), sizes: ['half', 'full'], render: () => <LastWorkoutWidget date={date} /> },
  { id: 'tomorrow', group: 'Training', title: t('widgets.title.tomorrow'), description: t('widgets.about.tomorrow'), sizes: ['half', 'full'], render: () => <TomorrowWidget date={date} /> },
  { id: 'bests', group: 'Training', title: t('widgets.title.bests'), description: t('widgets.about.bests'), sizes: ['full', 'half'], render: () => <BestsWidget date={date} /> },
];
