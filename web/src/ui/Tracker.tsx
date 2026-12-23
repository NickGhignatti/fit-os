import { useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { eaten, emptyDay, withGrams, withoutEntry, type FoodLogDay, type FoodLogEntry } from '../domain/foodLog';
import { clockNow, mealAt } from '../domain/mealTime';
import { portionNutrients, type Nutrients } from '../domain/nutrition';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import { MAX_MEALS, type Profile } from '../domain/profile';
import { mapStream } from '../domain/stream';
import { calorieDay, observeDailyTargets, type MealLog } from '../domain/useCases';
import { DEFAULT_MEALS, dateTitle, formatGrams, formatKcal, parseNumber, relativeDay, shortDayName, today } from './format';
import { EnergyCard, Fab, Icons, Loading, Modal, PageHeader } from './kit';
import { TargetsDialog } from './TargetsDialog';
import { ShareSheet } from './Transfer';

/** The meals of a day the user chose, or the usual four. Diet plans with meals that day win over it. */
export const mealNamesOf = (profile: Profile): readonly string[] => profile.mealNames ?? DEFAULT_MEALS;

const SUGGESTED: Record<number, readonly string[]> = {
  1: ['Meal'],
  2: ['Lunch', 'Dinner'],
  3: ['Breakfast', 'Lunch', 'Dinner'],
  4: DEFAULT_MEALS,
  5: ['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Dinner'],
  6: ['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Dinner', 'Evening snack'],
};
const suggested = (n: number): readonly string[] => SUGGESTED[n] ?? [...SUGGESTED[6]!, ...Array.from({ length: n - 6 }, (_, i) => `Meal ${i + 7}`)];

/** Whether every meal has a name of its own. */
export const areDistinct = (names: readonly string[]): boolean =>
  names.every((name) => name.trim()) && new Set(names.map((name) => name.trim().toLowerCase())).size === names.length;

/**
 * How many meals a day, and their names. Untouched suggestions follow the count; once a name is
 * edited, changing the count only adds or drops meals at the end.
 */
export const MealNames = ({ names, onChange }: { names: readonly string[]; onChange: (names: readonly string[]) => void }) => {
  const resize = (n: number) => {
    if (names.join('\n') === suggested(names.length).join('\n')) onChange(suggested(n));
    else onChange(n < names.length ? names.slice(0, n) : [...names, ...suggested(n).slice(names.length)]);
  };
  return (
    <>
      <div className="stepper" role="group" aria-label="Number of meals">
        <button type="button" className="icon-btn round" aria-label="One meal fewer" disabled={names.length <= 1} onClick={() => resize(names.length - 1)}>−</button>
        <span className="stepper-value" aria-live="polite">{names.length}</span>
        <button type="button" className="icon-btn round" aria-label="One more meal" disabled={names.length >= MAX_MEALS} onClick={() => resize(names.length + 1)}>+</button>
      </div>
      {names.map((name, i) => (
        <input key={i} className="field" aria-label={`Meal ${i + 1}`} value={name} maxLength={40}
          onChange={(e) => onChange(names.map((n, j) => (j === i ? e.target.value : n)))} />
      ))}
      {!areDistinct(names) && <p className="small danger-text">Give every meal its own name.</p>}
    </>
  );
};

const MealsDialog = ({ names, planSetsMeals, onSave, onClose }: {
  names: readonly string[]; planSetsMeals: boolean; onSave: (names: readonly string[]) => void; onClose: () => void;
}) => {
  const [list, setList] = useState<readonly string[]>(names);
  const valid = areDistinct(list);
  return (
    <Modal title="Meals per day" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) { onSave(list.map((name) => name.trim())); onClose(); } }}>
        <MealNames names={list} onChange={setList} />
        {planSetsMeals && <p className="small muted">Your active diet sets the meals today. These are used on days it plans none.</p>}
        <div className="actions">
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn" disabled={!valid}>Save</button>
        </div>
      </form>
    </Modal>
  );
};

const MACRO_DOTS = [
  { key: 'protein', label: 'P', color: 'var(--protein)' },
  { key: 'carbs', label: 'C', color: 'var(--carbs)' },
  { key: 'fat', label: 'F', color: 'var(--fat)' },
] as const;

export const MacroLine = ({ n }: { n: Nutrients }) => (
  <div className="meal-macros small muted">
    {MACRO_DOTS.map((m) => <span key={m.key}><i style={{ background: m.color }} />{m.label} {Math.round(n[m.key])} g</span>)}
  </div>
);

const EntryDialog = ({ entry, onSave, onDelete, onClose }: {
  entry: FoodLogEntry; onSave: (grams: number) => void; onDelete: () => void; onClose: () => void;
}) => {
  const [text, setText] = useState(String(entry.portion.grams));
  const grams = parseNumber(text);
  const valid = grams !== null && grams > 0 && grams <= 100_000;
  return (
    <Modal title={entry.portion.food.name} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) { onSave(grams); onClose(); } }}>
        <label className="stack"><span className="small muted">Grams</span>
          <input className="field" inputMode="decimal" value={text} autoFocus onChange={(e) => setText(e.target.value)} /></label>
        <div className="actions">
          <button type="button" className="btn danger" onClick={() => { onDelete(); onClose(); }}>Remove</button>
          <button type="submit" className="btn" disabled={!valid}>Save</button>
        </div>
      </form>
    </Modal>
  );
};

/** The calories of each day of a week against the [goal]; tapping a day opens it. */
export const WeekCalories = ({ week, days, date, goal, onPick }: {
  week: readonly LocalDate[]; days: readonly FoodLogDay[]; date: LocalDate; goal: number | undefined; onPick: (date: LocalDate) => void;
}) => {
  const kcalOn = (d: LocalDate) => Math.round(eaten(days.find((x) => x.date === d)?.entries ?? []).kcal);
  const top = Math.max(goal ?? 0, ...week.map(kcalOn), 1000);
  const step = [250, 500, 1000, 2000].find((s) => top / s <= 4) ?? 5000;
  const lines = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  return (
    <section className="card" aria-label="Calories this week">
      <div className="row between"><span className="title">Week</span>{goal !== undefined && <span className="small muted goal-key">goal {formatKcal(goal)}</span>}</div>
      <div className="week-chart">
        <div className="week-grid" aria-hidden="true">{lines.map((kcal) => <span key={kcal} style={{ bottom: `${(kcal / top) * 100}%` }}><i>{kcal}</i></span>)}</div>
        <ul className={`week-bars tall ${goal !== undefined ? 'with-goal' : ''}`} style={{ '--goal': `${((goal ?? 0) / top) * 100}%` } as CSSProperties}>
          {week.map((d) => (
            <li key={d}>
              <button aria-label={`${dateTitle(d)}: ${formatKcal(kcalOn(d))}`} aria-pressed={d === date} onClick={() => onPick(d)}>
                <span className="small">{d === date ? kcalOn(d) : ''}</span>
                <span className="week-bar"><i style={{ height: `${(kcalOn(d) / top) * 100}%` }} /></span>
                <span className="small">{shortDayName(weekdayOf(d))[0]}<br />{Number(d.slice(8))}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

/** What was eaten, meal by meal, with the calories and macros of each food; tapping one changes it. */
const EatenLog = ({ meals, onEdit }: { meals: readonly MealLog[]; onEdit: (entry: FoodLogEntry) => void }) => (
  <section className="eaten-log" aria-label="Eaten">
    {meals.length === 0 && <p className="muted">Nothing logged yet. Tick off a meal on Diet, or add a food with the round button.</p>}
    {meals.map((m) => (
      <section key={m.name} className="log-meal" aria-label={m.name}>
        <div className="log-head"><h3>{m.name}</h3><span>{formatKcal(m.eaten.kcal)}</span></div>
        {m.entries.map((entry) => {
          const n = portionNutrients(entry.portion);
          return (
            <button key={entry.id} className="list-item" onClick={() => onEdit(entry)}>
              <span className="grow"><span className="title">{entry.portion.food.name}</span>{' '}<span className="small muted log-line">{formatGrams(entry.portion.grams)}</span></span>{' '}
              <span className="log-side"><b>{formatKcal(n.kcal)}</b>{' '}<MacroLine n={n} /></span>
            </button>
          );
        })}
      </section>
    ))}
  </section>
);

/** What was eaten on a day, against the goal: its energy and macros, its week, and every food logged. */
export const Tracker = () => {
  const [params, setParams] = useSearchParams();
  const now = today();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date')! : now;
  const { repos } = useContainer();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<FoodLogEntry | null>(null);
  const [open, setOpen] = useState<'targets' | 'meals' | 'share' | null>(null);
  const close = () => setOpen(null);
  const monday = mondayOnOrBefore(date);
  const profile = useStream((c) => c.repos.profile.observeProfile());
  const plan = useStream((c) => mapStream(c.repos.dietPlans.observeActivePlan(), (active) => ({ active })));
  const days = useStream((c) => c.repos.foodLog.observeDays(monday, addDays(monday, 6)), [monday]);
  const loaded = useStream((c) => observeDailyTargets(c.repos.profile, date), [date]);
  // Going to another day keeps the last targets until its own are read, so the page doesn't blink.
  const kept = useRef(loaded);
  if (loaded !== undefined) kept.current = loaded;
  const targets = kept.current;

  if (!days || !plan || !profile || targets === undefined) return <Loading />;

  const go = (d: LocalDate) => setParams(d === now ? {} : { date: d }, { replace: true });
  const logDay = days.find((d) => d.date === date) ?? emptyDay(date);
  const day = calorieDay(logDay, plan.active, mealNamesOf(profile));
  const goal = targets?.nutrients.kcal ?? day.planned?.kcal;
  // Food from the round button goes to the meal for the time of day; the picker can change it.
  const meal = day.meals[mealAt(day.meals.map((m) => ({ name: m.name, time: m.planned?.time })), clockNow())];
  const pickLink = (name: string, extra = '') => `/food/pick?date=${date}&meal=${encodeURIComponent(name)}${extra}`;

  return (
    <>
      <PageHeader title="Tracker" subtitle={relativeDay(date, now)} actions={
        <>
          <button className="icon-btn" aria-label="Previous day" onClick={() => go(addDays(date, -1))}>‹</button>
          <button className="icon-btn" aria-label="Next day" onClick={() => go(addDays(date, 1))}>›</button>
        </>
      } />

      <EnergyCard label="Daily energy balance" eaten={day.eaten} goal={goal} goalLabel={targets ? 'goal' : 'planned'} macroGoals={targets?.nutrients}
        action={<button className="icon-btn" aria-label="Edit daily targets" onClick={() => setOpen('targets')}>{Icons.pencil}</button>}>
        <span><Link to="/profile">Set up your profile</Link> to get a daily goal, <button className="link" onClick={() => setOpen('targets')}>set your own targets</button>, or plan your diet with foods from the database.</span>
      </EnergyCard>
      <WeekCalories week={Array.from({ length: 7 }, (_, i) => addDays(monday, i))} days={days} date={date} goal={goal} onPick={go} />

      <h2>Eaten</h2>
      <EatenLog meals={day.meals.filter((m) => m.entries.length > 0)} onEdit={setEditing} />

      <Fab label="Log food" icon={Icons.grid} actions={[
        ...(meal ? [
          { label: `Search food for ${meal.name}`, short: 'Search', icon: Icons.search, onSelect: () => navigate(pickLink(meal.name)) },
          { label: `Scan a barcode for ${meal.name}`, short: 'Scan', icon: Icons.scan, onSelect: () => navigate(pickLink(meal.name, '&scan=1')) },
          { label: `Photo of ${meal.name}`, short: 'Photo', icon: Icons.camera, onSelect: () => navigate(pickLink(meal.name).replace('/food/pick', '/food/photo')) },
        ] : []),
        { label: 'Meals per day', short: 'Meals', icon: Icons.list, onSelect: () => setOpen('meals') },
        { label: "Share this day's food log", short: 'Share', icon: Icons.share, disabled: logDay.entries.length === 0, onSelect: () => setOpen('share') },
      ]} />
      {open === 'meals' && (
        <MealsDialog names={mealNamesOf(profile)} planSetsMeals={day.meals.some((m) => m.planned)} onClose={close}
          onSave={(list) => void repos.profile.saveProfile({ ...profile, mealNames: list.join('\n') === DEFAULT_MEALS.join('\n') ? null : list })} />
      )}
      {open === 'targets' && <TargetsDialog onClose={close} />}
      {open === 'share' && <ShareSheet kind="food_log_day" data={logDay} title={`Food log ${date}`} onClose={close} />}
      {editing && (
        <EntryDialog entry={editing} onClose={() => setEditing(null)}
          onSave={(grams) => void repos.foodLog.saveDay(withGrams(logDay, editing.id, grams))}
          onDelete={() => void repos.foodLog.saveDay(withoutEntry(logDay, editing.id))} />
      )}
    </>
  );
};
