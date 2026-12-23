import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { addDays, type LocalDate } from '../domain/plan';
import { observeDayAgenda } from '../domain/useCases';
import { dateTitle, relativeDay, today } from './format';
import { Empty, Fab, Icons, Loading, PageHeader, type FabAction } from './kit';
import { WorkoutCard } from './WorkoutCard';

const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The page of one workout: its day, showing nothing else. */
export const workoutPath = (date: LocalDate, workoutId: string): string => `/day/${date}?workout=${workoutId}`;

/** What was logged on a day, or only the workout the address asks for. */
export const Day = () => {
  const { date = '' } = useParams();
  const only = useSearchParams()[0].get('workout');
  const navigate = useNavigate();
  const valid = VALID_DATE.test(date);
  const agenda = useStream((c) => observeDayAgenda(c.repos, valid ? date : today()), [date, valid]);

  const workouts = (agenda?.workouts ?? []).filter((w) => only === null || w.id === only);

  // While training the + only adds exercises: to the session under way, or, with several, to the
  // one picked from the fan. On an empty day the first exercise brings its own workout.
  const addExercise: FabAction[] = workouts.length === 0
    ? [{ label: 'Add exercise', icon: Icons.workout, onSelect: () => navigate(`/exercises/pick?date=${date}`) }]
    : workouts.map((w) => ({
      ...(workouts.length > 1 ? { label: `Add exercise to ${w.title}`, short: w.title } : { label: 'Add exercise' }), icon: Icons.workout,
      onSelect: () => navigate(`/exercises/pick?workout=${w.id}`),
    }));

  if (!valid) return <Empty>That isn't a date. <button className="link" onClick={() => navigate('/')}>Go to today</button></Empty>;
  if (!agenda) return <Loading />;
  if (only !== null) {
    const [workout] = workouts;
    return (
      <>
        <PageHeader back title={workout?.title ?? 'Workout'} subtitle={dateTitle(date)} />
        {workout ? (
          <>
            <WorkoutCard workout={workout} titled={false} />
            <Fab label="Add to this workout" actions={addExercise} />
          </>
        ) : <Empty>This workout no longer exists.<br /><Link to="/workouts" replace>Back to workouts</Link></Empty>}
      </>
    );
  }

  return (
    <>
      <PageHeader back title={relativeDay(date)} subtitle={date === today() ? dateTitle(date) : undefined} actions={
        <>
          <button className="icon-btn" aria-label="Previous day" onClick={() => navigate(`/day/${addDays(date, -1)}`, { replace: true })}>‹</button>
          <button className="icon-btn" aria-label="Next day" onClick={() => navigate(`/day/${addDays(date, 1)}`, { replace: true })}>›</button>
        </>
      } />
      {workouts.map((w) => <WorkoutCard key={w.id} workout={w} />)}
      {workouts.length === 0 && <Empty>Nothing logged on this day.<br />Tap + to add an exercise.</Empty>}
      <Fab label="Add to this day" actions={addExercise} />
    </>
  );
};
