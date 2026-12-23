import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { MUSCLES } from '../domain/catalog';
import { addDays, mondayOnOrBefore, type LocalDate } from '../domain/plan';
import { weightChange, type WeightEntry } from '../domain/profile';
import { FIRST_DAY, setsPerMuscle, trainingStats } from '../domain/trainingHistory';
import { doneSetsOf, type Workout } from '../domain/workout';
import { workoutPath } from './Day';
import { MUSCLE_LABEL, dateTitle, formatKg, today } from './format';
import { Icons, Segmented } from './kit';
import { MuscleMap, levelsBySets, useMuscleLookup } from './MuscleMap';

const WEEKS = 53;
const CELL = 14;
const PITCH = 17;
const GRID_WIDTH = WEEKS * PITCH;
const GRID_HEIGHT = 7 * PITCH + 16;

/** Colour steps of a day by its done sets: none, a few, a normal session, a long one. */
export const stepOf = (sets: number): number => (sets === 0 ? 0 : sets < 8 ? 1 : sets < 16 ? 2 : 3);

/** The last year as a grid, a column per week and a row per weekday, greener with more sets done. Tap a day, or pick its date, for its workouts. */
const ActivityGrid = ({ workouts, date }: { workouts: readonly Workout[]; date: LocalDate }) => {
  const [selected, setSelected] = useState(date);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { scroller.current!.scrollLeft = GRID_WIDTH; }, []); // the latest weeks first
  const sets = new Map<LocalDate, number>();
  for (const w of workouts) sets.set(w.date, (sets.get(w.date) ?? 0) + doneSetsOf(w));
  const first = addDays(mondayOnOrBefore(date), -7 * (WEEKS - 1));
  const days = Array.from({ length: WEEKS * 7 }, (_, i) => addDays(first, i)).filter((d) => d <= date);
  const trained = days.filter((d) => (sets.get(d) ?? 0) > 0).length;
  const months = days.flatMap((d, i) => (i % 7 === 0 && d.slice(8) <= '07' ? [{ week: i / 7, name: new Date(`${d}T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' }) }] : []));
  const setsLabel = (n: number) => `${n} ${n === 1 ? 'set' : 'sets'}`;
  const logged = workouts.filter((w) => w.date === selected);
  return (
    <section className="card" aria-label="Activity">
      <div><span className="title">Activity</span> <span className="small muted">last 12 months · by sets done</span></div>
      <div className="activity-scroll" ref={scroller}>
        <svg className="activity" width={GRID_WIDTH} height={GRID_HEIGHT} viewBox={`-1.5 -16 ${GRID_WIDTH} ${GRID_HEIGHT}`} role="img"
          aria-label={`Trained on ${trained} ${trained === 1 ? 'day' : 'days'} in the last 12 months`}>
          {months.map((m) => <text key={m.week} x={m.week * PITCH} y={-5}>{m.name}</text>)}
          {days.map((d, i) => (
            <rect key={d} data-date={d} className={`step-${stepOf(sets.get(d) ?? 0)} ${d === selected ? 'selected' : ''}`} x={Math.floor(i / 7) * PITCH} y={(i % 7) * PITCH}
              width={CELL} height={CELL} rx="3.5" onClick={() => setSelected(d)}>
              <title>{dateTitle(d)}: {setsLabel(sets.get(d) ?? 0)}</title>
            </rect>
          ))}
        </svg>
      </div>
      <div className="activity-legend small muted" aria-hidden="true">
        Fewer sets{[0, 1, 2, 3].map((s) => <svg key={s} className="activity" width="12" height="12"><rect className={`step-${s}`} width="12" height="12" rx="3" /></svg>)}More sets
      </div>
      <div className="activity-day">
        <input type="date" className="field" aria-label="Day" value={selected} max={date} onChange={(e) => e.target.value && setSelected(e.target.value)} />
        <span className="small muted grow">
          {logged.length === 0 ? 'No workouts' : logged.map((w) => <Link key={w.id} to={workoutPath(w.date, w.id)}>{w.title} · {setsLabel(doneSetsOf(w))}</Link>)}
        </span>
      </div>
    </section>
  );
};

type Span = '7' | '30' | '90' | 'all';
const SPANS: readonly { value: Span; label: string }[] = [{ value: '7', label: 'Week' }, { value: '30', label: '30d' }, { value: '90', label: '90d' }, { value: 'all', label: 'All' }];

/** Which muscles got how many sets, on the body and as a list, and which got none. */
const MuscleBalance = ({ workouts, date }: { workouts: readonly Workout[]; date: LocalDate }) => {
  const [span, setSpan] = useState<Span>('7');
  const library = useMuscleLookup();
  if (!library) return null;
  const since = span === 'all' ? FIRST_DAY : addDays(date, 1 - Number(span));
  const sets = setsPerMuscle(workouts.filter((w) => w.date >= since), library);
  const ranked = [...sets].sort((a, b) => b[1] - a[1]);
  const most = ranked[0]?.[1] ?? 1;
  const untrained = MUSCLES.filter((m) => !sets.has(m));
  return (
    <section className="card" aria-label="Muscle balance">
      <div style={{ marginBottom: 10 }}><span className="title">Muscle balance</span> <span className="small muted">by sets worked</span></div>
      <Segmented<Span> label="Period" value={span} onChange={setSpan} options={SPANS} />
      <MuscleMap label={span === 'all' ? 'Sets per muscle, all time' : `Sets per muscle, last ${span} days`} levels={levelsBySets(sets)} />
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

/** The training so far: totals, a year of days, and the balance between muscles once a set is done. */
export const TrainingOverview = ({ weights }: { weights: readonly WeightEntry[] }) => {
  const date = today();
  const workouts = useStream((c) => c.repos.workouts.observeWorkoutsBetween(FIRST_DAY, date), [date]);
  if (!workouts) return null;
  const stats = trainingStats(workouts, date);
  const change = weightChange(weights, addDays(date, -30));
  const tile = (icon: ReactNode, label: string, value: string) => (
    <div className="card stat"><span className="stat-label">{icon}{label}</span><span className="metric-value">{value}</span></div>
  );
  return (
    <>
      <section className="stats" aria-label="Your training">
        {tile(Icons.workout, 'Workouts', String(stats.sessions))}
        {tile(Icons.calendar, 'This month', String(stats.thisMonth))}
        {tile(Icons.flame, 'Week streak', String(stats.streak))}
        {tile(Icons.weight, 'Weight 30d', change === null ? '–' : `${change > 0 ? '+' : ''}${formatKg(change)}`)}
      </section>
      <ActivityGrid workouts={workouts} date={date} />
      {stats.sessions > 0 && <MuscleBalance workouts={workouts} date={date} />}
    </>
  );
};
