import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { mealNutrients } from '../domain/diet';
import { clockNow, mealAt } from '../domain/mealTime';
import type { WidgetSlot } from '../domain/profile';
import { observeCalorieDay, observeDailyTargets, observeDayAgenda, observeTrainingWeeks, startPlannedSession } from '../domain/useCases';
import { doneSetsOf, totalSetsOf } from '../domain/workout';
import { workoutPath } from './Day';
import { DEFAULT_MEALS, dateTitle, formatKcal, today } from './format';
import { useToast } from './hooks';
import { Carousel, EnergyCard, Fab, Icons, Loading, PageHeader, PlayIcon } from './kit';
import { SessionMuscles } from './MuscleMap';
import { NextMealWidget, foodWidgets } from './FoodWidgets';
import { TargetsDialog } from './TargetsDialog';
import { trainingWidgets } from './TrainingWidgets';
import { WhatsNew } from './WhatsNew';
import { restQuoteFor } from './restDay';
import { mealNamesOf } from './Tracker';
import { CompositionCard, WeightDialog, metricWidgets } from './Weight';
import { WidgetBoard } from './Widgets';

/** What Today shows until the user picks: the day's energy, training and meals. */
const DEFAULT_TODAY: readonly WidgetSlot[] = [
  { id: 'energy', size: 'full' }, { id: 'training', size: 'full' }, { id: 'progress', size: 'full' }, { id: 'meals', size: 'full' },
];

interface Count { readonly done: number; readonly total: number }

const percentOf = (c: Count): number => (c.total > 0 ? Math.round(Math.min(c.done / c.total, 1) * 100) : 0);

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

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
  const targets = useStream((c) => observeDailyTargets(c.repos.profile));
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const [weighing, setWeighing] = useState(false);
  const [targeting, setTargeting] = useState(false);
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
  const nextIndex = mealAt(calories.meals.map((m) => ({ name: m.name, time: m.planned?.time })), clockNow());
  const nextMeal = calories.meals[nextIndex];
  const mealsLeft = calories.meals.slice(nextIndex).filter((m) => m.entries.length === 0);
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
          id: 'energy', group: 'Food', title: 'Energy', description: 'Calories and macros eaten against your goal', sizes: ['full', 'half'],
          render: () => (
            <EnergyCard label="Energy consumed" eaten={calories.eaten} goal={targets?.kcal} macroGoals={targets ?? undefined}>
              <span><button className="link" onClick={() => setTargeting(true)}>Set your daily targets</button> to see what is left.</span>
            </EnergyCard>
          ),
        },
        { id: 'training', group: 'Training', title: 'Training', description: 'The sessions left to do today, or a rest-day note', sizes: ['full', 'half'], render: () => (trainsToday ? training : restDay) },
        {
          id: 'meals', group: 'Food', title: 'Meals', description: 'Your diet’s meals for today, ticked off as you log them; just the next one when small', sizes: ['full', 'half'],
          render: (size) => (!eatsByPlan ? null : size === 'full' ? meals : <NextMealWidget meal={mealsLeft[0]} />),
        },
        ...trainingWidgets(weeks, date),
        ...foodWidgets({ date, day: calories, goals: targets ?? undefined, link: foodLink }),
        {
          id: 'composition', group: 'Body', title: 'Body composition', description: 'Lean mass, muscle, water and fat on the figure', sizes: ['full'],
          render: () => <CompositionCard entries={weights} onLog={() => setWeighing(true)} />,
        },
        ...metricWidgets(weights),
      ]} slots={profile?.layout?.today ?? DEFAULT_TODAY}
        onChange={(today) => { if (profile) void repos.profile.saveProfile({ ...profile, layout: { ...profile.layout, today } }); }} />

      <Fab label="Log food or weight" actions={[
        { label: 'Search food', short: 'Food', icon: Icons.search, onSelect: () => navigate(foodLink()) },
        { label: 'Scan a barcode', short: 'Scan', icon: Icons.scan, onSelect: () => navigate(foodLink('&scan=1')) },
        { label: 'Photo of a meal', short: 'Photo', icon: Icons.camera, onSelect: () => navigate(foodLink().replace('/food/pick', '/food/photo')) },
        { label: 'Weight', icon: Icons.weight, onSelect: () => setWeighing(true) },
      ]} />
      {targeting && <TargetsDialog onClose={() => setTargeting(false)} />}
      {weighing && <WeightDialog date={date} onClose={() => setWeighing(false)} />}
    </div>
  );
};
