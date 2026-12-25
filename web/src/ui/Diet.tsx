import { useState } from 'react';
import { Trans } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import {
  asWeek, daysOfMeal, mealNutrients, mealTitle, mealsOfWeek, mealsOnDay, nutrientsOnDay, packWeek, sameNamed, type DietPlan, type Meal, type PlannedFood,
} from '../domain/diet';
import { deleteFood, newDietPlan, newMeal, putMeal, splitMeal, updateFood } from '../domain/edit';
import { clockNow, mealAt, parseClock, usualTime } from '../domain/mealTime';
import { portionNutrients, sum } from '../domain/nutrition';
import { daysOf, weekdayOf, type LocalDate, type PlanDay } from '../domain/plan';
import { logPlannedMeal, logWater, observeCalorieDay, unlogMeal, type CalorieDay, type MealLog } from '../domain/useCases';
import { t } from '../i18n';
import { AmountDialog, TextFoodDialog } from './FoodPicker';
import { DEFAULT_MEALS, dateTitle, dayName, formatGrams, formatKcal, formatLitres, formatMacros, mealFromLabel, mealLabel, shortDayName, today } from './format';
import { useToast } from './hooks';
import { ConfirmDialog, Empty, Fab, Icons, Loading, MacroLine, Modal, PageHeader, Tiles, RoundActions, type FabAction } from './kit';
import { DIET_TEXTS, PlanMenu, PlanRows } from './Plans';
import { MealNames, areDistinct } from './Tracker';
import { ShareButton, useImportFileAction, useOpenLinkAction } from './Transfer';
import { BodyStats, CompositionCard, METRICS, MetricCard, WeightDialog } from './Weight';

const WEEK = daysOf('weekly');

/** "Every day", "Sunday", or "Mon, Wed, Fri". */
const daysText = (days: readonly PlanDay[]): string =>
  days.length === WEEK.length ? t('format.everyDay') : days.length === 1 ? dayName(days[0]!) : days.map(shortDayName).join(', ');

const dietSummary = (plan: DietPlan): string => {
  const n = mealsOfWeek(asWeek(plan)).length;
  return n === 0 ? t('dietPlan.noMeals') : t('dietPlan.meals', { count: n });
};

/** The days of the week as round buttons, any number of them on. */
const DayToggles = ({ label, days = WEEK, value, onChange }: {
  label: string; days?: readonly PlanDay[]; value: readonly PlanDay[]; onChange: (days: PlanDay[]) => void;
}) => (
  <div className="day-toggles" role="group" aria-label={label}>
    {days.map((d) => {
      const on = value.includes(d);
      return (
        <button key={d} type="button" aria-label={dayName(d)} aria-pressed={on} className={on ? 'on' : ''}
          onClick={() => onChange(WEEK.filter((x) => (x === d ? !on : value.includes(x))))}>
          {dayName(d)[0]}
        </button>
      );
    })}
  </div>
);

/** A meal's name, time and days, new or changed. */
const MealDialog = ({ plan, meal, onSubmit, onDelete, onClose }: {
  plan: DietPlan; meal?: Meal; onSubmit: (meal: Meal, days: readonly PlanDay[]) => void; onDelete?: () => void; onClose: () => void;
}) => {
  const [name, setName] = useState(meal ? mealLabel(meal.name) : '');
  const [time, setTime] = useState(() => (meal && parseClock(meal.time) !== null ? meal.time.trim().replace('.', ':').padStart(5, '0') : ''));
  const [timed, setTimed] = useState(false);
  const [picked, setPicked] = useState<readonly PlanDay[] | null>(null);
  // A name the diet has already stays as it is stored there.
  const storedName = [...(meal ? [meal] : []), ...mealsOfWeek(plan)].find((m) => mealLabel(m.name) === name.trim())?.name ?? mealFromLabel(name.trim());
  const taken = WEEK.filter((d) => mealsOnDay(plan, d).some((m) => sameNamed(m, { id: meal?.id ?? '', name: storedName })));
  // Until the days are touched, a new meal goes on those that have no meal by its name.
  const days = picked ?? (meal ? daysOfMeal(plan, meal.id) : WEEK.filter((d) => !taken.includes(d)));
  const replaced = days.filter((d) => taken.includes(d));
  const valid = name.trim() !== '' && days.length > 0;
  return (
    <Modal title={t(meal ? 'dietPlan.editMeal' : 'dietPlan.addMeal')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        // A time written before there was a clock ("after training") stays until a new one is set.
        onSubmit({ ...(meal ?? newMeal(storedName)), name: storedName, time: timed || !meal ? time : time || meal.time }, days);
        onClose();
      }}>
        <input className="field" aria-label={t('food.meal')} placeholder={t('dietPlan.mealHint')} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        {!meal && (
          <div className="pills wrap">
            {DEFAULT_MEALS.map((n) => (
              <button key={n} type="button" className={`pill ${mealLabel(n) === name ? 'on' : ''}`} onClick={() => { setName(mealLabel(n)); setTime(usualTime(n)); }}>{mealLabel(n)}</button>
            ))}
          </div>
        )}
        <label className="row"><span className="grow">{t('dietPlan.time')}</span>
          <input className="field time-field" type="time" value={time} onChange={(e) => { setTimed(true); setTime(e.target.value); }} /></label>
        <div className="row between"><span>{t('dietPlan.days')}</span><span className="small muted">{days.length > 0 ? daysText(days) : t('dietPlan.chooseDay')}</span></div>
        <DayToggles label={t('dietPlan.days')} value={days} onChange={setPicked} />
        {replaced.length > 0 && <p className="small danger-text">{t('dietPlan.replaces', { meal: name.trim(), days: daysText(replaced) })}</p>}
        <RoundActions label={t(meal ? 'common.save' : 'food.add')} disabled={!valid} onDelete={onDelete} deleteLabel={t('dietPlan.deleteMeal')} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** Chooses the days that get their own copy of a meal. */
const SplitDialog = ({ meal, days, onSubmit, onClose }: {
  meal: Meal; days: readonly PlanDay[]; onSubmit: (days: readonly PlanDay[]) => void; onClose: () => void;
}) => {
  const [picked, setPicked] = useState<readonly PlanDay[]>([]);
  return (
    <Modal title={t('dietPlan.different', { meal: mealLabel(meal.name) })} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); onSubmit(picked); }}>
        <p className="muted">{t('dietPlan.whichDays')}</p>
        <DayToggles label={t('dietPlan.days')} days={days} value={picked} onChange={setPicked} />
        <RoundActions label={t('dietPlan.continue')} disabled={picked.length === 0 || picked.length === days.length} onClose={onClose} />
      </form>
    </Modal>
  );
};

const amountOf = (food: PlannedFood): string => (food.portion ? formatGrams(food.portion.grams) : food.quantity);

/** Logs a planned meal as it is written, only today. Once logged it shows a check or, with [onUndo], a round button to take it back. */
const LogMeal = ({ meal, day, onUndo }: { meal: Meal; day: CalorieDay | undefined; onUndo?: (log: MealLog) => void }) => {
  const { repos } = useContainer();
  const toast = useToast();
  const log = day?.meals.find((m) => m.name === meal.name);
  if (!day || !log) return null;
  if (log.entries.length > 0) {
    return onUndo
      ? <button className="round-btn no" aria-label={t('dietPlan.undoMeal', { meal: mealLabel(meal.name) })} onClick={() => onUndo(log)}>{Icons.close}</button>
      : <span className="done-mark" role="img" aria-label={t('dietPlan.logged')}>{Icons.check}</span>;
  }
  if (day.date !== today() || !log.canLogAsPlanned) return null;
  return (
    <button className={onUndo ? 'round-btn yes' : 'btn grow'} aria-label={t('dietPlan.logMeal', { meal: mealLabel(meal.name) })}
      onClick={() => void logPlannedMeal(repos, day.date, meal).then((n) => toast(t('dietPlan.loggedFoods', { count: n, meal: mealLabel(meal.name) })))}>
      {onUndo ? Icons.check : t('dietPlan.logAsPlanned')}
    </button>
  );
};

/** Foods a card shows before it only counts the rest. */
const SHOWN_FOODS = 4;

/** A meal of the diet with the days it is eaten on; tapping it opens its sheet. */
const MealCard = ({ meal, days }: { meal: Meal; days: readonly PlanDay[] }) => {
  const n = mealNutrients(meal);
  const hidden = meal.foods.length - SHOWN_FOODS;
  return (
    <section className="card week-card" aria-label={mealLabel(meal.name)}>
      <div className="meal-head">
        <div className="grow">
          <div className="eyebrow">{[meal.time, daysText(days)].filter(Boolean).join(' · ')}</div>
          <Link className="meal-name card-link" to={`?meal=${meal.id}`}>{mealLabel(meal.name)}</Link>
        </div>
        {n && <div className="meal-kcal"><b>{Math.round(n.kcal)}</b><span className="small muted">kcal</span></div>}
      </div>
      {meal.foods.length === 0 && <p className="small muted">{t('dietPlan.tapToAddFoods')}</p>}
      {meal.foods.slice(0, SHOWN_FOODS).map((f) => (
        <div key={f.id} className="exercise-row"><span>{f.name}</span><span className="muted">{amountOf(f)}</span></div>
      ))}
      {hidden > 0 && <div className="small muted">{t('dietPlan.moreFoods', { count: hidden })}</div>}
    </section>
  );
};

/**
 * One meal of the diet, opened from its card: tap a food to change how much, add others, or change
 * the meal itself with the pencil. What changes, changes on every day the meal is on.
 */
const MealSheet = ({ plan, meal, date, onClose }: { plan: DietPlan; meal: Meal; date?: LocalDate; onClose: () => void }) => {
  const { repos } = useContainer();
  const [, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<{ kind: 'edit' | 'delete' | 'split' } | { kind: 'food'; food: PlannedFood } | null>(null);
  const close = () => setDialog(null);
  const save = (p: DietPlan) => repos.dietPlans.save(packWeek(p));
  const days = daysOfMeal(plan, meal.id);
  const n = mealNutrients(meal);
  const day = useStream((c) => observeCalorieDay(c.repos, date ?? '1970-01-01', []), [date]);

  if (dialog?.kind === 'edit') {
    return <MealDialog plan={plan} meal={meal} onClose={close} onDelete={() => setDialog({ kind: 'delete' })} onSubmit={(m, on) => void save(putMeal(plan, m, on))} />;
  }
  if (dialog?.kind === 'delete') {
    return (
      <ConfirmDialog title={t('dietPlan.deleteMealTitle')} message={t('dietPlan.deleteMealAbout', { meal: mealLabel(meal.name), days: daysText(days) })} onClose={close}
        onConfirm={() => { void save(putMeal(plan, meal, [])); onClose(); }} />
    );
  }
  if (dialog?.kind === 'split') {
    return (
      <SplitDialog meal={meal} days={days} onClose={close} onSubmit={(on) => {
        const split = splitMeal(plan, meal, on);
        // Straight on to the copy, whose sheet takes the place of this one.
        void save(split.plan).then(() => setParams((p) => { p.set('meal', split.meal.id); return p; }, { replace: true }));
      }} />
    );
  }
  if (dialog?.kind === 'food') {
    const { food } = dialog;
    const remove = () => { void save(deleteFood(plan, food.id)); close(); };
    return food.portion
      ? <AmountDialog food={food.portion.food} grams={food.portion.grams} onClose={close} onDelete={remove} onSubmit={(portion) => void save(updateFood(plan, food.id, food.name, '', portion))} />
      : <TextFoodDialog food={food} onClose={close} onDelete={remove} onSubmit={(name, quantity) => void save(updateFood(plan, food.id, name, quantity))} />;
  }

  return (
    <Modal title={mealLabel(meal.name)} onClose={onClose}>
      <button className="icon-btn round sheet-close" aria-label={t('common.close')} onClick={onClose}>{Icons.close}</button>
      <div className="session-sheet">
        <div className="sheet-scroll">
          <div className="sheet-top">
            <div className="grow">
              <div className="title">{[meal.time, daysText(days)].filter(Boolean).join(' · ')}</div>
              {n ? <div className="meal-sum"><b>{Math.round(n.kcal)}</b> <span className="muted">kcal</span><MacroLine n={n} /></div> : <div className="small muted">{t('dietPlan.addFoodsHint')}</div>}
            </div>
            <button className="icon-btn round" aria-label={t('dietPlan.editNamed', { name: mealLabel(meal.name) })} onClick={() => setDialog({ kind: 'edit' })}>{Icons.pencil}</button>
          </div>
          <ol className="sheet-list">
            {meal.foods.map((food) => (
              <li key={food.id}>
                <button className="sheet-exercise" onClick={() => setDialog({ kind: 'food', food })}>
                  <span className="grow"><span className="title">{food.name}</span>{!food.portion && <span className="small muted">{t('dietPlan.noNutrition')}</span>}</span>{' '}
                  {amountOf(food) && <span className="sheet-round">{amountOf(food)}</span>}{' '}
                  {food.portion && <span className="sheet-round work">{formatKcal(portionNutrients(food.portion).kcal)}</span>}
                </button>
              </li>
            ))}
          </ol>
          <Link className="add-row" to={`/food/pick?plan=${plan.id}&meal=${meal.id}`}>{Icons.plus}{t('dietPlan.addFood')}</Link>
          {days.length > 1 && <button className="link split-link" onClick={() => setDialog({ kind: 'split' })}>{t('dietPlan.split')}</button>}
        </div>
        <div className="sheet-foot"><LogMeal meal={meal} day={day} /></div>
      </div>
    </Modal>
  );
};

/** One tap's worth of water: a glass. */
const GLASS_ML = 250;

/** Water drunk today, a glass at a time. */
export const WaterCard = ({ date }: { date: LocalDate }) => {
  const { repos } = useContainer();
  const day = useStream((c) => c.repos.foodLog.observeDay(date), [date]);
  const ml = day?.waterMl ?? 0;
  return (
    <section className="card metric half water" aria-label={t('dietPlan.water')}>
      <div className="row between"><span className="metric-label">{t('dietPlan.water')}</span>{Icons.drop}</div>
      <div><span className="metric-value">{formatLitres(ml)}</span> <span className="small muted">{t('dietPlan.litresToday')}</span></div>
      <div className="water-actions">
        <button className="icon-btn round" aria-label={t('dietPlan.removeWater', { ml: GLASS_ML })} disabled={ml === 0} onClick={() => void logWater(repos, date, -GLASS_ML)}>−</button>
        <button className="btn secondary grow" disabled={!day} onClick={() => void logWater(repos, date, GLASS_ML)}>+ {GLASS_ML} ml</button>
      </div>
    </section>
  );
};

/** Today's meals of the active diet, each in a few words; tapping one opens exactly what to eat. */
const TodayMeals = ({ plan, date }: { plan: DietPlan; date: LocalDate }) => {
  const { repos } = useContainer();
  const meals = mealsOnDay(plan, weekdayOf(date));
  const day = useStream((c) => observeCalorieDay(c.repos, date, []), [date]);
  const isLogged = (meal: Meal) => day?.meals.some((m) => m.name === meal.name && m.entries.length > 0) ?? false;
  const [undoing, setUndoing] = useState<MealLog | null>(null);
  const undo = (log: MealLog) => {
    const asPlanned = log.entries.every(({ portion }) => log.planned?.foods.some((f) => f.portion?.food.id === portion.food.id && f.portion.grams === portion.grams));
    // Foods added or changed by hand can't be logged again with one tap, so ask first.
    if (asPlanned) void unlogMeal(repos, date, log.name);
    else setUndoing(log);
  };
  const next = day && meals.slice(mealAt(meals, clockNow())).find((m) => !isLogged(m));
  return (
    <section aria-label={t('dietPlan.whatToEat')}>
      <div className="section-head">
        <h2>{t('dietPlan.whatToEat')}</h2>
        {meals.length > 0 && <span className="chip done">{t('dietPlan.loggedOf', { done: meals.filter(isLogged).length, total: meals.length })}</span>}
      </div>
      {meals.length === 0 && <Empty>{t('dietPlan.nothingPlanned')}<br /><Link to={`/food/plan/${plan.id}`}>{t('dietPlan.editNamed', { name: plan.name })}</Link></Empty>}
      {meals.map((meal) => {
        const n = mealNutrients(meal);
        return (
          <section key={meal.id} className={`card week-card today-meal ${isLogged(meal) ? 'eaten' : ''}`} aria-label={mealLabel(meal.name)}>
            <div className="grow">
              <div className="today-meal-when">
                {[meal.time, mealLabel(meal.name)].filter(Boolean).join(' · ')}
                {isLogged(meal) ? <span className="chip done">{t('dietPlan.logged')}</span> : meal === next && <span className="chip next">{t('dietPlan.next')}</span>}
              </div>
              <Link className="title card-link" to={`/food?meal=${meal.id}`}>{mealTitle(meal) || t('dietPlan.noFoods')}</Link>
              {n && <div className="small muted">{formatKcal(n.kcal)} · {formatMacros(n)}</div>}
            </div>
            <LogMeal meal={meal} day={day} onUndo={undo} />
          </section>
        );
      })}
      {undoing && (
        <ConfirmDialog title={t('dietPlan.undoTitle', { meal: mealLabel(undoing.name) })} confirmLabel={t('dietPlan.remove')} onClose={() => setUndoing(null)} onConfirm={() => void unlogMeal(repos, date, undoing.name)}
          message={t('dietPlan.undoAbout', { meal: mealLabel(undoing.name), foods: undoing.entries.map((e) => e.portion.food.name).join(', ') })} />
      )}
    </section>
  );
};

const NewDietDialog = ({ onCreate, onClose }: { onCreate: (name: string, meals: readonly string[]) => void; onClose: () => void }) => {
  const [name, setName] = useState(t('dietPlan.defaultName'));
  const [meals, setMeals] = useState<readonly string[]>(() => DEFAULT_MEALS.map(mealLabel));
  const valid = name.trim() !== '' && areDistinct(meals);
  return (
    <Modal title={t('dietPlan.newDiet')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (valid) { onCreate(name.trim(), meals.map((m) => mealFromLabel(m.trim()))); onClose(); } }}>
        <input className="field" aria-label={t('food.name')} maxLength={80} value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
        <span className="small muted">{t('dietPlan.mealsADay')}</span>
        <MealNames names={meals} onChange={setMeals} />
        <p className="small muted">{t('dietPlan.newDietAbout')}</p>
        <RoundActions label={t('food.create')} disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};

export const Food = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const date = today();
  const { repos } = useContainer();
  const plans = useStream((c) => c.repos.dietPlans.observePlans());
  const weights = useStream((c) => c.repos.profile.observeWeights());
  const [open, setOpen] = useState<'list' | 'add' | 'new' | 'weight' | null>(null);
  const close = () => setOpen(null);
  const [importFile, importing] = useImportFileAction();
  const [openLink, openingLink] = useOpenLinkAction();
  const href = (p: DietPlan) => `/food/plan/${p.id}`;

  const weigh: FabAction = { label: t('dietPlan.logWeight'), icon: Icons.weight, onSelect: () => setOpen('weight') };
  const weighing = open === 'weight' && <WeightDialog date={date} onClose={close} />;

  if (params.get('tab') === 'stats') {
    return <><PageHeader back title={t('dietPlan.stats')} />{weights ? <BodyStats entries={weights} /> : <Loading />}<Fab label={t('dietPlan.addMeasurement')} actions={[weigh]} />{weighing}</>;
  }

  const active = plans?.find((p) => p.isActive);
  const plan = active && asWeek(active);
  // The open meal lives in the address, so Back closes it, and coming back from adding a food finds it open.
  const meal = plan && mealsOfWeek(plan).find((m) => m.id === params.get('meal'));
  const create = (name: string, meals: readonly string[]) => {
    const empty = { ...newDietPlan(name), isActive: !active };
    const created = meals.map((m) => newMeal(m, usualTime(m))).reduce((p, m) => putMeal(p, m, WEEK), empty as DietPlan);
    void repos.dietPlans.save(packWeek(created)).then(() => navigate(href(created)));
  };
  const waysToAdd: FabAction[] = [
    { label: t('dietPlan.newDiet'), icon: Icons.meal, onSelect: () => setOpen('new') }, importFile, openLink,
  ];
  return (
    <>
      <PageHeader title={t('app.diet')} subtitle={dateTitle(date)} />
      <div className="side-by-side">
        <WaterCard date={date} />
        {weights && <MetricCard metric={METRICS[0]!} entries={weights} size="half" />}
      </div>
      {weights && <CompositionCard entries={weights} onLog={() => setOpen('weight')} />}
      {plans === undefined ? <Loading /> : !plan ? (
        <Empty>
          {t('dietPlan.noActive')}<br />
          {plans.length > 0
            ? <Trans i18nKey="dietPlan.openOrCreate" t={t} components={{ list: <button className="link" onClick={() => setOpen('list')} />, new: <button className="link" onClick={() => setOpen('new')} /> }} />
            : <button className="link" onClick={() => setOpen('new')}>{t('dietPlan.createFirst')}</button>}
        </Empty>
      ) : (
        <TodayMeals plan={plan} date={date} />
      )}
      <Fab label={t('dietPlan.actions')} actions={[
        ...(plan ? [{ label: t('dietPlan.editNamed', { name: plan.name }), short: t('dietPlan.editDiet'), icon: Icons.pencil, onSelect: () => navigate(href(plan)) }] : []),
        weigh,
        { label: t('dietPlan.yourDiets'), icon: Icons.clipboard, onSelect: () => setOpen('list') },
        { label: t('dietPlan.createDiet'), icon: Icons.createDiet, onSelect: () => setOpen('add') },
      ]} />
      {plan && meal && <MealSheet key={meal.id} plan={plan} meal={meal} date={date} onClose={() => navigate(-1)} />}
      {open === 'new' && <NewDietDialog onCreate={create} onClose={close} />}
      {open === 'add' && (
        <Modal title={t('dietPlan.createDiet')} onClose={close}>
          <Tiles actions={waysToAdd} onPick={close} />
        </Modal>
      )}
      {open === 'list' && (
        <Modal title={t('dietPlan.yourDiets')} onClose={close}>
          {plans?.length
            ? <PlanRows plans={[...plans].sort((a, b) => Number(b.isActive) - Number(a.isActive))} repo={repos.dietPlans} texts={DIET_TEXTS} summary={dietSummary} href={href} onOpen={close} />
            : <p className="muted">{t('dietPlan.noDiets')} <button className="link" onClick={() => setOpen('new')}>{t('dietPlan.createOne')}</button></p>}
        </Modal>
      )}
      {importing}
      {openingLink}
      {weighing}
    </>
  );
};

/** What the diet adds up to: one number when every day is alike, else the average and a bar per day. */
const WeekTotal = ({ plan }: { plan: DietPlan }) => {
  const days = WEEK.flatMap((day) => { const n = nutrientsOnDay(plan, day); return n ? [{ day, n }] : []; });
  const uncounted = mealsOfWeek(plan).flatMap((m) => m.foods).filter((f) => !f.portion).length;
  if (days.length === 0) return null;
  const total = sum(days.map(({ n }) => n));
  const average = { kcal: total.kcal / days.length, protein: total.protein / days.length, carbs: total.carbs / days.length, fat: total.fat / days.length };
  const kcalOn = (day: PlanDay) => Math.round(days.find((d) => d.day === day)?.n.kcal ?? 0);
  const alike = new Set(WEEK.map(kcalOn)).size === 1;
  const most = Math.max(...WEEK.map(kcalOn));
  return (
    <section className="card" aria-label={t('dietPlan.total')}>
      <div className="meal-sum"><b>{Math.round(average.kcal)}</b> <span className="muted">{t(alike ? 'dietPlan.kcalEveryDay' : 'dietPlan.kcalAverageDay')}</span></div>
      <MacroLine n={average} />
      {!alike && (
        <ul className="week-bars" aria-label={t('dietPlan.caloriesPerDay')}>
          {WEEK.map((d) => (
            <li key={d} aria-label={`${dayName(d)}: ${formatKcal(kcalOn(d))}`}>
              <span className="small">{kcalOn(d) || '–'}</span>
              <span className="week-bar"><i style={{ height: `${most > 0 ? (kcalOn(d) / most) * 100 : 0}%` }} /></span>
              <span className="small muted">{dayName(d)[0]}</span>
            </li>
          ))}
        </ul>
      )}
      {uncounted > 0 && <p className="small muted">{t('dietPlan.uncounted', { count: uncounted })}</p>}
    </section>
  );
};

const PlanBody = ({ plan }: { plan: DietPlan }) => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const meals = mealsOfWeek(plan);
  const meal = meals.find((m) => m.id === params.get('meal'));
  return (
    <>
      <label className="card row"><span className="grow"><span className="title">{t('dietPlan.follow')}</span><br /><span className="small muted">{t('dietPlan.followAbout')}</span></span>
        <input type="checkbox" className="switch" checked={plan.isActive} onChange={(e) => void repos.dietPlans.setPlanActive(plan.id, e.target.checked)} /></label>
      <WeekTotal plan={plan} />
      {meals.length === 0 && <Empty>{t('dietPlan.noMealsYet')}<br />{t('dietPlan.tapToAdd')}</Empty>}
      {meals.map((m) => <MealCard key={m.id} meal={m} days={daysOfMeal(plan, m.id)} />)}
      <Fab label={t('dietPlan.addToDiet')} actions={[{ label: t('dietPlan.addMeal'), icon: Icons.meal, onSelect: () => setAdding(true) }]} />
      {adding && (
        <MealDialog plan={plan} onClose={() => setAdding(false)}
          onSubmit={(m, days) => void repos.dietPlans.save(packWeek(putMeal(plan, m, days))).then(() => navigate(`?meal=${m.id}`))} />
      )}
      {meal && <MealSheet key={meal.id} plan={plan} meal={meal} onClose={() => navigate(-1)} />}
    </>
  );
};

export const DietPlanScreen = () => {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const plan = useStream((c) => c.repos.dietPlans.observePlan(id), [id]);

  if (plan === undefined) return <Loading />;
  if (plan === null) {
    return <Empty>{t('dietPlan.gone')}<br /><button className="link" onClick={() => navigate('/food', { replace: true })}>{t('dietPlan.backToDiets')}</button></Empty>;
  }
  return (
    <>
      <PageHeader back title={plan.name} actions={
        <>
          <ShareButton kind="diet_plan" data={plan} title={plan.name} />
          <PlanMenu plan={plan} repo={repos.dietPlans} texts={DIET_TEXTS} afterDelete={() => navigate('/food', { replace: true })} />
        </>
      } />
      <PlanBody plan={asWeek(plan)} />
    </>
  );
};
