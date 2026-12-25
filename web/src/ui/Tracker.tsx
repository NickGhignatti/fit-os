import { useState, type CSSProperties } from 'react';
import { Trans } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { eaten, emptyDay, withGrams, withoutEntry, type FoodLogDay, type FoodLogEntry } from '../domain/foodLog';
import { clockNow, mealAt } from '../domain/mealTime';
import { portionNutrients } from '../domain/nutrition';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import { MAX_MEALS } from '../domain/profile';
import { mapStream } from '../domain/stream';
import { calorieDay, observeDailyTargets, type MealLog } from '../domain/useCases';
import { t } from '../i18n';
import { AmountDialog } from './FoodPicker';
import { DEFAULT_MEALS, dateTitle, formatGrams, formatKcal, mealFromLabel, mealLabel, mealNamesOf, relativeDay, shortDayName, today } from './format';
import { EnergyCard, Fab, Icons, Loading, MacroLine, Modal, RoundActions, PageHeader } from './kit';
import { TargetsDialog } from './TargetsDialog';
import { ShareSheet } from './Transfer';

const suggested = (n: number): readonly string[] => {
  const [breakfast, lunch, snack, dinner] = [t('meal.breakfast'), t('meal.lunch'), t('meal.snack'), t('meal.dinner')];
  const five = [breakfast, t('tracker.morningSnack'), lunch, t('tracker.afternoonSnack'), dinner];
  switch (n) {
    case 1: return [t('tracker.meal')];
    case 2: return [lunch, dinner];
    case 3: return [breakfast, lunch, dinner];
    case 4: return [breakfast, lunch, snack, dinner];
    case 5: return five;
    default: return [...five, t('tracker.eveningSnack'), ...Array.from({ length: n - 6 }, (_, i) => t('tracker.mealNumber', { number: i + 7 }))];
  }
};

/** Whether every meal has a name of its own, as people read it. */
export const areDistinct = (names: readonly string[]): boolean =>
  names.every((name) => name.trim()) && new Set(names.map((name) => mealLabel(name.trim()).toLowerCase())).size === names.length;

/**
 * How many meals a day, and their names. Untouched suggestions follow the count; once a name is
 * edited, changing the count only adds or drops meals at the end. [names] are the ones people read.
 */
export const MealNames = ({ names, onChange }: { names: readonly string[]; onChange: (names: readonly string[]) => void }) => {
  const resize = (n: number) => {
    if (names.join('\n') === suggested(names.length).join('\n')) onChange(suggested(n));
    else onChange(n < names.length ? names.slice(0, n) : [...names, ...suggested(n).slice(names.length)]);
  };
  return (
    <>
      <div className="stepper" role="group" aria-label={t('tracker.numberOfMeals')}>
        <button type="button" className="icon-btn round" aria-label={t('tracker.mealFewer')} disabled={names.length <= 1} onClick={() => resize(names.length - 1)}>−</button>
        <span className="stepper-value" aria-live="polite">{names.length}</span>
        <button type="button" className="icon-btn round" aria-label={t('tracker.mealMore')} disabled={names.length >= MAX_MEALS} onClick={() => resize(names.length + 1)}>+</button>
      </div>
      {names.map((name, i) => (
        <input key={i} className="field" aria-label={t('tracker.mealNumber', { number: i + 1 })} value={name} maxLength={40}
          onChange={(e) => onChange(names.map((n, j) => (j === i ? e.target.value : n)))} />
      ))}
      {!areDistinct(names) && <p className="small danger-text">{t('tracker.ownNames')}</p>}
    </>
  );
};

const MealsDialog = ({ names, planSetsMeals, onSave, onClose }: {
  names: readonly string[]; planSetsMeals: boolean; onSave: (names: readonly string[]) => void; onClose: () => void;
}) => {
  const [list, setList] = useState<readonly string[]>(() => names.map(mealLabel));
  const valid = areDistinct(list);
  const stored = (label: string) => names.find((name) => mealLabel(name) === label) ?? mealFromLabel(label);
  return (
    <Modal title={t('tracker.mealsPerDay')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) { onSave(list.map((name) => stored(name.trim()))); onClose(); } }}>
        <MealNames names={list} onChange={setList} />
        {planSetsMeals && <p className="small muted">{t('tracker.dietSetsMeals')}</p>}
        <RoundActions label={t('common.save')} disabled={!valid} onClose={onClose} />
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
    <section className="card" aria-label={t('tracker.caloriesThisWeek')}>
      <div className="row between"><span className="title">{t('tracker.week')}</span>{goal !== undefined && <span className="small muted goal-key">{t('tracker.goal', { kcal: formatKcal(goal) })}</span>}</div>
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
  <section className="eaten-log" aria-label={t('tracker.eaten')}>
    {meals.length === 0 && <p className="muted">{t('tracker.nothingLogged')}</p>}
    {meals.map((m) => (
      <section key={m.name} className="log-meal" aria-label={mealLabel(m.name)}>
        <div className="log-head"><h3>{mealLabel(m.name)}</h3><span>{formatKcal(m.eaten.kcal)}</span></div>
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
  const targets = useStream((c) => observeDailyTargets(c.repos.profile));

  if (!days || !plan || !profile || targets === undefined) return <Loading />;

  const go = (d: LocalDate) => setParams(d === now ? {} : { date: d }, { replace: true });
  const logDay = days.find((d) => d.date === date) ?? emptyDay(date);
  const day = calorieDay(logDay, plan.active, mealNamesOf(profile));
  const goal = targets?.kcal ?? day.planned?.kcal;
  // Food from the round button goes to the meal for the time of day; the picker can change it.
  const meal = day.meals[mealAt(day.meals.map((m) => ({ name: m.name, time: m.planned?.time })), clockNow())];
  const pickLink = (name: string, extra = '') => `/food/pick?date=${date}&meal=${encodeURIComponent(name)}${extra}`;

  return (
    <>
      <PageHeader title={t('app.tracker')} subtitle={relativeDay(date, now)} actions={
        <>
          <button className="icon-btn" aria-label={t('tracker.previousDay')} onClick={() => go(addDays(date, -1))}>‹</button>
          <button className="icon-btn" aria-label={t('tracker.nextDay')} onClick={() => go(addDays(date, 1))}>›</button>
        </>
      } />

      <EnergyCard label={t('tracker.energyBalance')} eaten={day.eaten} goal={goal} goalLabel={t(targets ? 'energy.goal' : 'tracker.planned')} macroGoals={targets ?? undefined}
        action={<button className="icon-btn" aria-label={t('tracker.editTargets')} onClick={() => setOpen('targets')}>{Icons.pencil}</button>}>
        <span><Trans i18nKey="tracker.setTargets" t={t} components={{ open: <button className="link" onClick={() => setOpen('targets')} /> }} /></span>
      </EnergyCard>
      <WeekCalories week={Array.from({ length: 7 }, (_, i) => addDays(monday, i))} days={days} date={date} goal={goal} onPick={go} />

      <h2>{t('tracker.eaten')}</h2>
      <EatenLog meals={day.meals.filter((m) => m.entries.length > 0)} onEdit={setEditing} />

      <Fab label={t('tracker.logFood')} actions={[
        ...(meal ? [
          { label: t('tracker.searchFor', { meal: mealLabel(meal.name) }), short: t('tracker.search'), icon: Icons.search, onSelect: () => navigate(pickLink(meal.name)) },
          { label: t('tracker.scanFor', { meal: mealLabel(meal.name) }), short: t('tracker.scan'), icon: Icons.scan, onSelect: () => navigate(pickLink(meal.name, '&scan=1')) },
          { label: t('tracker.photoOf', { meal: mealLabel(meal.name) }), short: t('tracker.photo'), icon: Icons.camera, onSelect: () => navigate(pickLink(meal.name).replace('/food/pick', '/food/photo')) },
        ] : []),
        { label: t('tracker.mealsPerDay'), icon: Icons.meal, onSelect: () => setOpen('meals') },
        { label: t('tracker.share'), icon: Icons.share, disabled: logDay.entries.length === 0, onSelect: () => setOpen('share') },
      ]} />
      {open === 'meals' && (
        <MealsDialog names={mealNamesOf(profile)} planSetsMeals={day.meals.some((m) => m.planned)} onClose={close}
          onSave={(list) => void repos.profile.saveProfile({ ...profile, mealNames: list.join('\n') === DEFAULT_MEALS.join('\n') ? null : list })} />
      )}
      {open === 'targets' && <TargetsDialog onClose={close} />}
      {open === 'share' && <ShareSheet kind="food_log_day" data={logDay} title={t('tracker.shareTitle', { date })} onClose={close} />}
      {editing && (
        <AmountDialog food={editing.portion.food} grams={editing.portion.grams} onClose={() => setEditing(null)}
          onSubmit={({ grams }) => void repos.foodLog.saveDay(withGrams(logDay, editing.id, grams))}
          onDelete={() => { void repos.foodLog.saveDay(withoutEntry(logDay, editing.id)); setEditing(null); }} />
      )}
    </>
  );
};
