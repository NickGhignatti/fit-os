import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { mealNutrients, mealTitle } from '../domain/diet';
import type { Nutrients } from '../domain/nutrition';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import type { WidgetSize } from '../domain/profile';
import { FIRST_DAY, setsPerMuscle, trainingStats } from '../domain/trainingHistory';
import type { MealLog, TrainingWeek } from '../domain/useCases';
import { MUSCLE_LABEL, dateTitle, formatKcal, shortDayName } from './format';
import { Icons, ProgressRing } from './kit';
import { MuscleMap, levelsBySets, useMuscleLookup } from './MuscleMap';

/** A widget's card, with its name small at the top. */
const WidgetCard = ({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) => (
  <section className="card widget-card" aria-label={title}>
    <div className="row between"><span className="metric-label">{title}</span>{icon}</div>
    {children}
  </section>
);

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
export const WeekWidget = ({ weeks, date, size }: { weeks: readonly TrainingWeek[]; date: LocalDate; size: WidgetSize }) => {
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
    <WidgetCard title="Training week" icon={<span className="small muted">{caption}</span>}>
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

const MACRO_RINGS = [
  { key: 'protein', label: 'Protein', color: 'var(--protein)', r: 43 },
  { key: 'carbs', label: 'Carbs', color: 'var(--carbs)', r: 32 },
  { key: 'fat', label: 'Fat', color: 'var(--fat)', r: 21 },
] as const;

/** Protein, carbs and fat as rings one inside the other, each closing at its goal. */
export const MacrosWidget = ({ eaten, goals }: { eaten: Nutrients; goals: Nutrients | undefined }) => (
  <WidgetCard title="Macros">
    <div className="macro-rings">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        {MACRO_RINGS.map(({ key, color, r }) => {
          const length = 2 * Math.PI * r;
          const ratio = goals && goals[key] > 0 ? Math.min(eaten[key] / goals[key], 1) : 0;
          return (
            <g key={key} style={{ '--color': color } as CSSProperties} transform="rotate(-90 50 50)">
              <circle className="track" cx="50" cy="50" r={r} />
              {ratio > 0 && <circle cx="50" cy="50" r={r} strokeDasharray={length} strokeDashoffset={length * (1 - ratio)} />}
            </g>
          );
        })}
      </svg>
      <ul>
        {MACRO_RINGS.map(({ key, label, color }) => (
          <li key={key}><i style={{ background: color }} /><span className="macro-name">{label}</span> <b>{Math.round(eaten[key])}</b>{goals && <span className="muted">/{Math.round(goals[key])}</span>} g</li>
        ))}
      </ul>
    </div>
  </WidgetCard>
);

/** The body coloured by the sets each muscle got since Monday. */
export const MusclesWidget = ({ date }: { date: LocalDate }) => {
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
export const StreakWidget = ({ date }: { date: LocalDate }) => {
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), [date]);
  const streak = workouts ? trainingStats(workouts, date).streak : 0;
  return (
    <WidgetCard title="Streak">
      <div className={`streak ${streak > 0 ? 'on' : ''}`}>{Icons.flame}<b>{streak}</b></div>
      <span className="small muted">{streak === 0 ? 'Train this week to start one' : `${streak === 1 ? 'week' : 'weeks'} in a row`}</span>
    </WidgetCard>
  );
};

/** The next planned meal not logged yet, in a few words; tapping it opens exactly what to eat. */
export const NextMealWidget = ({ meal }: { meal: MealLog | undefined }) => {
  const kcal = meal?.planned ? mealNutrients(meal.planned)?.kcal : undefined;
  return (
    <WidgetCard title="Next meal" icon={meal?.planned?.time ? <span className="small muted">{meal.planned.time}</span> : undefined}>
      {meal ? <span className="next-meal-name">{meal.name}</span> : <span className="next-meal-name">All logged</span>}
      {meal?.planned && <Link className="next-meal-foods" to={`/food?meal=${meal.planned.id}`}>{mealTitle(meal.planned) || 'No foods yet'}</Link>}
      {kcal !== undefined && <span className="small muted">{formatKcal(kcal)}</span>}
    </WidgetCard>
  );
};
