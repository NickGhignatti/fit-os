import { useState } from 'react';
import { useStream } from '../app/hooks';
import { MUSCLES } from '../domain/catalog';
import { addDays, mondayOnOrBefore, type LocalDate } from '../domain/plan';
import { FIRST_DAY, setsPerMuscle, trainingStats } from '../domain/trainingHistory';
import { doneSetsOf, type Workout } from '../domain/workout';
import { MUSCLE_LABEL, dateTitle, formatVolume, today } from './format';
import { Segmented } from './kit';
import { MuscleMap, useMuscleLookup } from './MuscleMap';

const WEEKS = 26;
const CELL = 12;
const GAP = 2;

/** Colour steps of a day by its done sets: none, a few, a normal session, a long one. */
const stepOf = (sets: number): number => (sets === 0 ? 0 : sets < 8 ? 1 : sets < 16 ? 2 : 3);

/** The last half year as a grid, a column per week and a row per weekday, greener with more sets done. */
const ActivityGrid = ({ workouts, date }: { workouts: readonly Workout[]; date: LocalDate }) => {
  const sets = new Map<LocalDate, number>();
  for (const w of workouts) sets.set(w.date, (sets.get(w.date) ?? 0) + doneSetsOf(w));
  const first = addDays(mondayOnOrBefore(date), -7 * (WEEKS - 1));
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(first, i)).filter((d) => d <= date);
  const trained = days.filter((d) => (sets.get(d) ?? 0) > 0).length;
  const months = days.flatMap((d, i) => (i % 7 === 0 && d.slice(8) <= '07' ? [{ week: i / 7, name: new Date(`${d}T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' }) }] : []));
  return (
    <section className="card" aria-label="Activity">
      <div className="row between"><span className="title">Activity</span><span className="small muted">{trained} {trained === 1 ? 'day' : 'days'} in 6 months</span></div>
      <svg className="activity" viewBox={`0 -14 ${WEEKS * (CELL + GAP) - GAP} ${7 * (CELL + GAP) - GAP + 14}`} role="img" aria-label={`Trained on ${trained} ${trained === 1 ? 'day' : 'days'} in the last 6 months`}>
        {months.map((m) => <text key={m.week} x={m.week * (CELL + GAP)} y={-4}>{m.name}</text>)}
        {days.map((d, i) => (
          <rect key={d} className={`step-${stepOf(sets.get(d) ?? 0)}`} x={Math.floor(i / 7) * (CELL + GAP)} y={(i % 7) * (CELL + GAP)} width={CELL} height={CELL} rx="3">
            <title>{dateTitle(d)}: {sets.get(d) ?? 0} sets</title>
          </rect>
        ))}
      </svg>
    </section>
  );
};

type Span = '7' | '30';

/** Which muscles got how many sets lately, on the body and as a list, and which got none. */
const MuscleVolume = ({ workouts, date }: { workouts: readonly Workout[]; date: LocalDate }) => {
  const [span, setSpan] = useState<Span>('7');
  const library = useMuscleLookup();
  if (!library) return null;
  const since = addDays(date, 1 - Number(span));
  const sets = setsPerMuscle(workouts.filter((w) => w.date >= since), library);
  const ranked = [...sets].sort((a, b) => b[1] - a[1]);
  const most = ranked[0]?.[1] ?? 1;
  const untrained = MUSCLES.filter((m) => !sets.has(m));
  return (
    <section className="card" aria-label="Muscles trained">
      <div className="title" style={{ marginBottom: 10 }}>Muscles trained</div>
      <Segmented<Span> label="Period" value={span} onChange={setSpan} options={[{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }]} />
      <MuscleMap label={`Sets per muscle, last ${span} days`} levels={new Map(ranked.map(([m, n]) => [m, 0.2 + 0.8 * (n / most)]))} />
      {ranked.length === 0 ? <p className="small muted">No sets of library exercises in this period.</p> : (
        <>
          <ul className="muscle-sets">
            {ranked.map(([m, n]) => (
              <li key={m}><span>{MUSCLE_LABEL[m]}</span><span className="progress" aria-hidden="true"><span style={{ width: `${(n / most) * 100}%` }} /></span><b>{n}</b></li>
            ))}
          </ul>
          {untrained.length > 0 && <p className="small muted">Not trained: {untrained.map((m) => MUSCLE_LABEL[m]).join(', ')}</p>}
          <p className="small muted">Sets done. A muscle that only helps counts half.</p>
        </>
      )}
    </section>
  );
};

/** What all the workouts add up to; nothing until the first set is done. */
export const TrainingOverview = () => {
  const date = today();
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), [date]);
  if (!workouts) return null;
  const stats = trainingStats(workouts, date);
  if (stats.sessions === 0) return null;
  const tile = (label: string, value: string, unit = '') => (
    <div className="card stat"><span className="metric-label">{label}</span><span className="metric-value">{value}{unit && <small> {unit}</small>}</span></div>
  );
  return (
    <>
      <section className="stats" aria-label="Your training">
        {tile('Workouts', String(stats.sessions))}
        {tile('This month', String(stats.thisMonth))}
        {tile('Streak', String(stats.streak), stats.streak === 1 ? 'week' : 'weeks')}
        {tile('Lifted in total', formatVolume(stats.volume).replace(' kg', ''), 'kg')}
      </section>
      <ActivityGrid workouts={workouts} date={date} />
      <MuscleVolume workouts={workouts} date={date} />
    </>
  );
};
