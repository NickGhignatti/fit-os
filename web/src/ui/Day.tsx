import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useStream } from '../app/hooks';
import type { LocalDate } from '../domain/plan';
import { t } from '../i18n';
import { dateTitle } from './format';
import { Empty, Fab, Icons, Loading, PageHeader } from './kit';
import { WorkoutCard } from './WorkoutCard';

const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The page of one workout. */
export const workoutPath = (date: LocalDate, workoutId: string): string => `/day/${date}?workout=${workoutId}`;

/** One logged workout, the one the address asks for. */
export const Day = () => {
  const { date = '' } = useParams();
  const id = useSearchParams()[0].get('workout');
  const navigate = useNavigate();
  const workouts = useStream((c) => c.repos.workouts.observeWorkouts(date), [date]);

  if (!id || !VALID_DATE.test(date)) return <Navigate to="/" replace />;
  if (!workouts) return <Loading />;
  const workout = workouts.find((w) => w.id === id);
  return (
    <>
      <PageHeader back title={workout?.title ?? t('training.workout')} subtitle={dateTitle(date)} />
      {workout ? (
        <>
          <WorkoutCard workout={workout} />
          <Fab label={t('training.addTo')} actions={[{ label: t('training.addExercise'), icon: Icons.workout, onSelect: () => navigate(`/exercises/pick?workout=${id}`) }]} />
        </>
      ) : <Empty>{t('training.gone')}<br /><Link to="/workouts" replace>{t('training.backToWorkouts')}</Link></Empty>}
    </>
  );
};
