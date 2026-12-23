import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { mealNutrients } from '../domain/diet';
import { clockNow, mealAt } from '../domain/mealTime';
import { weekdayOf } from '../domain/plan';
import type { WidgetSlot } from '../domain/profile';
import { observeCalorieDay, observeDailyTargets, observeDayAgenda, observeTrainingWeeks, startPlannedSession, type TrainingWeek } from '../domain/useCases';
import { doneSetsOf, totalSetsOf } from '../domain/workout';
import { workoutPath } from './Day';
import { DEFAULT_MEALS, dateTitle, formatKcal, formatKg, parseNumber, shortDayName, today } from './format';
import { useToast } from './hooks';
import { Carousel, EnergyCard, Fab, Icons, Loading, PageHeader, PlayIcon, ProgressRing } from './kit';
import { SessionMuscles } from './MuscleMap';
import { WhatsNew } from './WhatsNew';
import { restQuoteFor } from './restDay';
import { mealNamesOf } from './Tracker';
import { WeightDialog, metricWidgets } from './Weight';
import { WidgetBoard } from './Widgets';

/** What Today shows until the user picks: the day's energy, training and meals. */
const DEFAULT_TODAY: readonly WidgetSlot[] = [
  { id: 'energy', size: 'full' }, { id: 'training', size: 'full' }, { id: 'progress', size: 'full' }, { id: 'meals', size: 'full' },
];

interface Count { readonly done: number; readonly total: number }

const percentOf = (c: Count): number => (c.total > 0 ? Math.round(Math.min(c.done / c.total, 1) * 100) : 0);

const Chevron = () => (
  <svg className="chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/**
 * Two rings for every active plan together: today's sets, and this week's sessions. Tapping a ring
 * opens what it counts, plan by plan, so you see what is done and what is left.
 */
const TrainingProgress = ({ weeks }: { weeks: readonly TrainingWeek[] }) => {
  const [open, setOpen] = useState<'day' | 'week' | null>(null);
  const planned = weeks.filter((w) => w.todaySets !== null);
  const day = planned.reduce<Count>((c, w) => ({ done: c.done + w.todaySets!.done, total: c.total + w.todaySets!.total }), { done: 0, total: 0 });
  const week = weeks.reduce<Count>((c, w) => ({ done: c.done + w.completedCount, total: c.total + w.days.length }), { done: 0, total: 0 });

  const ring = (key: 'day' | 'week', label: string, count: Count, caption: string) => (
    <button className="ring-btn" aria-expanded={open === key} aria-controls={`training-${key}`}
      aria-label={`${label}: ${count.total > 0 ? `${percentOf(count)}%, ` : ''}${caption}`}
      onClick={() => setOpen(open === key ? null : key)}>
      <ProgressRing value={count.done} max={count.total} />
      <span className="ring-text">
        <span className="title">{label} <Chevron /></span>
        <span className="small muted">{caption}</span>
      </span>
    </button>
  );

  return (
    <section className="card training-progress" aria-label="Training progress">
      <div className="rings">
        {ring('day', 'Today', day, planned.length === 0 ? 'Rest day' : `${day.done} of ${day.total} sets`)}
        {ring('week', 'This week', week, `${week.done} of ${week.total} sessions`)}
      </div>
      {open === 'day' && (
        <div id="training-day" className="ring-detail">
          {planned.length === 0 && <p className="small muted">No session planned today.</p>}
          {planned.map((w) => {
            const sets = w.todaySets!;
            const done = sets.total > 0 && sets.done === sets.total;
            return (
              <div key={w.plan.id} className="list-item" style={{ cursor: 'default' }}>
                <span className="grow title">{w.plan.name}</span>
                {done ? <span className="badge">Done ✓</span>
                  : <span className="small muted">{w.hasPendingSessionToday ? `Not started · ${sets.total} sets` : `${sets.done} of ${sets.total} sets`}</span>}
              </div>
            );
          })}
        </div>
      )}
      {open === 'week' && (
        <div id="training-week" className="ring-detail">
          {weeks.map((w) => (
            <section key={w.plan.id} aria-label={`${w.plan.name}, this week`}>
              <div className="row between">
                <span className="title">{w.plan.name}</span>
                <span className="small muted">{w.completedCount} of {w.days.length} sessions</span>
              </div>
              <div className="week" style={{ marginTop: 10 }}>
                {w.days.map((d) => (
                  <Link key={d.date} to={d.workoutId ? workoutPath(d.date, d.workoutId) : `/workouts?plan=${w.plan.id}&date=${d.date}`} className={`day ${d.isCompleted ? 'done' : ''} ${d.isToday ? 'today' : ''}`}
                    style={{ '--fill': `${percentOf(d.sets)}%` } as CSSProperties}
                    aria-label={`${w.plan.name}, ${dateTitle(d.date)}, ${d.isCompleted ? 'completed' : `${percentOf(d.sets)}% done`}`}>
                    {shortDayName(weekdayOf(d.date))}
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </section>
  );
};

export const Today = () => {
  const date = today();
  const { repos } = useContainer();
  const toast = useToast();
  const navigate = useNavigate();
  const agenda = useStream((c) => observeDayAgenda(c.repos, date), [date]);
  const weeks = useStream((c) => observeTrainingWeeks(c.repos, date), [date]);
  const profile = useStream((c) => c.repos.profile.observeProfile());
  const names = profile ? mealNamesOf(profile) : DEFAULT_MEALS;
  const calories = useStream((c) => observeCalorieDay(c.repos, date, names), [date, names.join('\n')]);
  const targets = useStream((c) => observeDailyTargets(c.repos.profile, date), [date]);
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const [weighing, setWeighing] = useState(false);
  const [slide, setSlide] = useState(0);

  // `null` means "not enough data"; `undefined` means "still loading".
  if (!agenda || !calories || weeks === undefined || targets === undefined || !weights) return <Loading />;

  // Today lists only what is left to do; the workout itself is logged on its own page.
  const unfinished = agenda.workouts.filter((w) => totalSetsOf(w) === 0 || doneSetsOf(w) < totalSetsOf(w));
  const nothingToDo = agenda.pendingSessions.length === 0 && unfinished.length === 0;
  // A section shows only on a day it has something for, except training: a day without it is a rest day.
  const trainsToday = weeks.some((w) => w.todaySets !== null) || agenda.workouts.length > 0;
  const eatsByPlan = calories.hasDietPlan && calories.meals.length > 0;
  const loggedMeals = calories.meals.filter((m) => m.entries.length > 0).length;
  // The meal for the time of day: marked in the list, and where food from the + goes (the picker can change it).
  const nextMeal = calories.meals[mealAt(calories.meals.map((m) => ({ name: m.name, time: m.planned?.time })), clockNow())];
  const foodLink = (extra = '') => (nextMeal ? `/food/pick?date=${date}&meal=${encodeURIComponent(nextMeal.name)}${extra}` : '/tracker');

  // What is already under way comes first.
  const sessions = [
    ...unfinished.map((w) => ({ title: w.title, card: (
      <div key={w.id} className="session">
        <div className="grow">
          <div className="eyebrow">In progress</div>
          <div className="session-title">{w.title}</div>
          <div className="session-meta">{doneSetsOf(w)} of {totalSetsOf(w)} sets done</div>
          <div className="session-bar"><span style={{ width: `${percentOf({ done: doneSetsOf(w), total: totalSetsOf(w) })}%` }} /></div>
        </div>
        <div className="session-side">
          <SessionMuscles exercises={w.exercises} />
          <Link className="play" aria-label={`Continue ${w.title}`} to={workoutPath(date, w.id)}><PlayIcon /></Link>
        </div>
      </div>
    ) })),
    ...agenda.pendingSessions.map((session) => ({ title: session.title, card: (
      <div key={session.planId} className="session">
        <div className="grow">
          <div className="eyebrow">Up next</div>
          <div className="session-title">{session.title}</div>
          <div className="session-meta">
            {session.exercises.length} {session.exercises.length === 1 ? 'exercise' : 'exercises'} · {session.exercises.reduce((n, e) => n + e.sets.length, 0)} sets
          </div>
          <div className="session-names">{session.exercises.map((e) => e.name).join(' · ')}</div>
        </div>
        <div className="session-side">
          <SessionMuscles exercises={session.exercises} />
          <button className="play" aria-label={`Start ${session.title}`}
            onClick={() => void startPlannedSession(repos, date, session.planId).then((id) => id && navigate(workoutPath(date, id)))}>
            <PlayIcon />
          </button>
        </div>
      </div>
    ) })),
  ];

  const training = (
    <>
      <h2>Training</h2>
      {nothingToDo ? (
        <div className="card today-done">
          <span className="done-mark"><CheckIcon /></span>
          <span>Training done for today.</span>
        </div>
      ) : (
        <section className="today-todo" aria-label="Training to do">
          {sessions.length === 1 ? sessions[0]!.card : (
            <Carousel label="Sessions to do" titles={sessions.map((s) => s.title)} index={Math.min(slide, sessions.length - 1)} onIndex={setSlide}>
              {sessions.map((s) => s.card)}
            </Carousel>
          )}
        </section>
      )}
    </>
  );

  const restDay = (
    <>
      <h2>Training</h2>
      <section className="card rest-day" aria-label="Rest day">
        <div className="eyebrow">Rest day</div>
        <p className="rest-quote">{restQuoteFor(date)}</p>
      </section>
    </>
  );

  const meals = (
    <>
      <div className="section-head">
        <h2>Meals</h2>
        <span className="small muted">{loggedMeals} of {calories.meals.length} logged</span>
      </div>
      <section className="card" aria-label="Nutrition checklist">
        <ol className="timeline">
          {calories.meals.map((meal) => {
            const logged = meal.entries.length > 0;
            const planned = meal.planned ? mealNutrients(meal.planned) : null;
            return (
              <li key={meal.name} className={logged ? 'logged' : meal === nextMeal ? 'next' : ''}>
                <span className="dot">{logged && <CheckIcon />}</span>
                <div className="grow">
                  <div className="title">{meal.name}</div>
                  <div className="small muted">
                    {logged ? 'Logged' : planned ? `${formatKcal(planned.kcal)} planned` : 'Pending'}
                  </div>
                </div>
                <span className="meal-side">{logged ? formatKcal(meal.eaten.kcal) : meal.planned?.time ?? ''}</span>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );

  return (
    <div className="today">
      <PageHeader title="Today" subtitle={dateTitle(date)} actions={<WhatsNew />} />

      <WidgetBoard label="Widgets" kinds={[
        {
          id: 'energy', title: 'Energy', description: 'Calories and macros eaten against your goal', sizes: ['full'],
          render: () => (
            <EnergyCard label="Energy consumed" eaten={calories.eaten} goal={targets?.nutrients.kcal} macroGoals={targets?.nutrients}>
              <span><Link to="/profile">Set up your profile</Link> to get a daily goal.</span>
            </EnergyCard>
          ),
        },
        { id: 'training', title: 'Training', description: 'The sessions left to do today, or a rest-day note', sizes: ['full'], render: () => (trainsToday ? training : restDay) },
        {
          id: 'progress', title: 'Training progress', description: "Today's sets and this week's sessions, as rings", sizes: ['full'],
          render: () => (trainsToday && weeks.length > 0 ? <TrainingProgress weeks={weeks} /> : null),
        },
        { id: 'meals', title: 'Meals', description: 'Your diet’s meals for today, ticked off as you log them', sizes: ['full'], render: () => (eatsByPlan ? meals : null) },
        ...metricWidgets(weights),
      ]} slots={profile?.layout?.today ?? DEFAULT_TODAY}
        onChange={(today) => { if (profile) void repos.profile.saveProfile({ ...profile, layout: { ...profile.layout, today } }); }} />

      <Fab label="Log food or weight" actions={[
        { label: 'Search food', short: 'Food', icon: Icons.search, onSelect: () => navigate(foodLink()) },
        { label: 'Scan a barcode', short: 'Scan', icon: Icons.scan, onSelect: () => navigate(foodLink('&scan=1')) },
        { label: 'Photo of a meal', short: 'Photo', icon: Icons.camera, onSelect: () => navigate(foodLink().replace('/food/pick', '/food/photo')) },
        { label: 'Weight', icon: Icons.weight, onSelect: () => setWeighing(true) },
      ]} />
      {weighing && <WeightDialog date={date} onClose={() => setWeighing(false)} />}
    </div>
  );
};
