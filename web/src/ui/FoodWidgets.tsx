import type { CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { mealNutrients, mealTitle } from '../domain/diet';
import { eaten as eatenIn } from '../domain/foodLog';
import { portionNutrients, sum, type Nutrients } from '../domain/nutrition';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import type { CalorieDay, MealLog } from '../domain/useCases';
import { t } from '../i18n';
import { WaterCard } from './Diet';
import { formatKcal, formatLitres, mealLabel, shortDayName } from './format';
import { Icons, MacroLine } from './kit';
import { WeekCalories } from './Tracker';
import { MiniBars, WidgetCard, type WidgetKind } from './Widgets';

const weekOf = (date: LocalDate): LocalDate[] => Array.from({ length: 7 }, (_, i) => addDays(mondayOnOrBefore(date), i));

const useWeekOfFood = (date: LocalDate) => {
  const [monday, sunday] = [weekOf(date)[0]!, weekOf(date)[6]!];
  return useStream((c) => c.repos.foodLog.observeDays(monday, sunday), [monday]) ?? [];
};

const MACRO_RINGS = [
  { key: 'protein', color: 'var(--protein)', r: 43 },
  { key: 'carbs', color: 'var(--carbs)', r: 32 },
  { key: 'fat', color: 'var(--fat)', r: 21 },
] as const;

/** Protein, carbs and fat as rings one inside the other, each closing at its goal. */
const MacrosWidget = ({ eaten, goals }: { eaten: Nutrients; goals: Nutrients | undefined }) => (
  <WidgetCard title={t('food.widget.macros')}>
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
        {MACRO_RINGS.map(({ key, color }) => (
          <li key={key}><i style={{ background: color }} /><span className="macro-name">{t(`macro.${key}`)}</span> <b>{Math.round(eaten[key])}</b>{goals && <span className="muted">/{Math.round(goals[key])}</span>} g</li>
        ))}
      </ul>
    </div>
  </WidgetCard>
);

/** The next planned meal not logged yet, in a few words; tapping it opens exactly what to eat. */
export const NextMealWidget = ({ meal }: { meal: MealLog | undefined }) => {
  const kcal = meal?.planned ? mealNutrients(meal.planned)?.kcal : undefined;
  return (
    <WidgetCard title={t('food.widget.nextMeal')} aside={meal?.planned?.time ? <span className="small muted">{meal.planned.time}</span> : undefined}>
      {meal ? <span className="next-meal-name">{mealLabel(meal.name)}</span> : <span className="next-meal-name">{t('food.widget.allLogged')}</span>}
      {meal?.planned && <Link className="next-meal-foods" to={`/food?meal=${meal.planned.id}`}>{mealTitle(meal.planned) || t('dietPlan.noFoods')}</Link>}
      {kcal !== undefined && <span className="small muted">{formatKcal(kcal)}</span>}
    </WidgetCard>
  );
};

const CalorieWeekWidget = ({ date, goal }: { date: LocalDate; goal: number | undefined }) => {
  const navigate = useNavigate();
  return <WeekCalories week={weekOf(date)} days={useWeekOfFood(date)} date={date} goal={goal} onPick={(d) => navigate(`/tracker?date=${d}`)} />;
};

/** The average of the last 7 days with food logged; today, still under way, is left out. */
const AverageDayWidget = ({ date }: { date: LocalDate }) => {
  const days = (useStream((c) => c.repos.foodLog.observeDays(addDays(date, -7), addDays(date, -1)), [date]) ?? []).filter((d) => d.entries.length > 0);
  const total = sum(days.map((d) => eatenIn(d.entries)));
  const average = { kcal: total.kcal / days.length, protein: total.protein / days.length, carbs: total.carbs / days.length, fat: total.fat / days.length };
  return (
    <WidgetCard title={t('food.widget.averageDay')}>
      <span className="widget-number">{days.length > 0 ? formatKcal(average.kcal) : '–'}</span>
      {days.length > 0 && <MacroLine n={average} />}
      <span className="small muted">{days.length > 0 ? t('food.widget.overDays', { days: days.length }) : t('food.widget.noFoodLogged')}</span>
    </WidgetCard>
  );
};

const SHOWN_FOODS = 4;

/** The foods logged last today. */
const EatenWidget = ({ day: { entries } }: { day: CalorieDay }) => (
  <WidgetCard title={t('food.widget.eatenToday')} aside={<Link className="small" to="/tracker">{t('food.widget.all')}</Link>}>
    {entries.length === 0 && <span className="small muted">{t('food.widget.nothingLogged')}</span>}
    <ul className="widget-list">
      {entries.slice(-SHOWN_FOODS).reverse().map((e) => <li key={e.id}><span>{e.portion.food.name}</span><b>{formatKcal(portionNutrients(e.portion).kcal)}</b></li>)}
    </ul>
  </WidgetCard>
);

const WaterWeekWidget = ({ date }: { date: LocalDate }) => {
  const days = useWeekOfFood(date);
  const bars = weekOf(date).map((d) => ({ key: d, value: days.find((x) => x.date === d)?.waterMl ?? 0, text: shortDayName(weekdayOf(d))[0]!, now: d === date }));
  const total = bars.reduce((ml, b) => ml + b.value, 0);
  return (
    <WidgetCard title={t('food.widget.waterWeek')}>
      <div><span className="widget-number">{formatLitres(total)}</span> <span className="small muted">L</span></div>
      <MiniBars label={t('food.widget.waterPerDay', { amounts: bars.map((b) => `${formatLitres(b.value)} L`).join(', ') })} bars={bars} />
    </WidgetCard>
  );
};

/** The ways to log food, without opening the round button. [link] adds to the meal for the time of day. */
const QuickAddWidget = ({ link }: { link: (extra?: string) => string }) => (
  <WidgetCard title={t('food.widget.addFood')}>
    <div className="quick-add">
      <Link to={link()}>{Icons.search}{t('food.search')}</Link>
      <Link to={link('&scan=1')}>{Icons.scan}{t('food.scan')}</Link>
      <Link to={link().replace('/food/pick', '/food/photo')}>{Icons.camera}{t('food.photo')}</Link>
    </div>
  </WidgetCard>
);

/** Every widget about food but the full list of meals, which Today draws itself. */
export const foodWidgets = ({ date, day, goals, link }: {
  date: LocalDate; day: CalorieDay; goals: Nutrients | undefined; link: (extra?: string) => string;
}): WidgetKind[] => [
  { id: 'macros', group: 'Food', title: t('food.widget.macros'), description: t('food.widget.macrosAbout'), sizes: ['half', 'full'], render: () => <MacrosWidget eaten={day.eaten} goals={goals} /> },
  { id: 'quickAdd', group: 'Food', title: t('food.widget.addFood'), description: t('food.widget.addFoodAbout'), sizes: ['full', 'half'], render: () => <QuickAddWidget link={link} /> },
  { id: 'eaten', group: 'Food', title: t('food.widget.eatenToday'), description: t('food.widget.eatenTodayAbout'), sizes: ['full', 'half'], render: () => <EatenWidget day={day} /> },
  { id: 'calorieWeek', group: 'Food', title: t('food.widget.calorieWeek'), description: t('food.widget.calorieWeekAbout'), sizes: ['full'], render: () => <CalorieWeekWidget date={date} goal={goals?.kcal} /> },
  { id: 'averageDay', group: 'Food', title: t('food.widget.averageDay'), description: t('food.widget.averageDayAbout'), sizes: ['half', 'full'], render: () => <AverageDayWidget date={date} /> },
  { id: 'water', group: 'Food', title: t('food.widget.water'), description: t('food.widget.waterAbout'), sizes: ['half', 'full'], render: () => <WaterCard date={date} /> },
  { id: 'waterWeek', group: 'Food', title: t('food.widget.waterWeek'), description: t('food.widget.waterWeekAbout'), sizes: ['half', 'full'], render: () => <WaterWeekWidget date={date} /> },
];
