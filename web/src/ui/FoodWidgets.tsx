import type { CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useStream } from '../app/hooks';
import { mealNutrients, mealTitle } from '../domain/diet';
import { eaten as eatenIn } from '../domain/foodLog';
import { portionNutrients, sum, type Nutrients } from '../domain/nutrition';
import { addDays, mondayOnOrBefore, weekdayOf, type LocalDate } from '../domain/plan';
import type { CalorieDay, MealLog } from '../domain/useCases';
import { WaterCard } from './Diet';
import { formatKcal, formatLitres, shortDayName } from './format';
import { Icons } from './kit';
import { MacroLine, WeekCalories } from './Tracker';
import { MiniBars, WidgetCard, type WidgetKind } from './Widgets';

const weekOf = (date: LocalDate): LocalDate[] => Array.from({ length: 7 }, (_, i) => addDays(mondayOnOrBefore(date), i));

const useWeekOfFood = (date: LocalDate) => {
  const [monday, sunday] = [weekOf(date)[0]!, weekOf(date)[6]!];
  return useStream((c) => c.repos.foodLog.observeDays(monday, sunday), [monday]) ?? [];
};

const MACRO_RINGS = [
  { key: 'protein', label: 'Protein', color: 'var(--protein)', r: 43 },
  { key: 'carbs', label: 'Carbs', color: 'var(--carbs)', r: 32 },
  { key: 'fat', label: 'Fat', color: 'var(--fat)', r: 21 },
] as const;

/** Protein, carbs and fat as rings one inside the other, each closing at its goal. */
const MacrosWidget = ({ eaten, goals }: { eaten: Nutrients; goals: Nutrients | undefined }) => (
  <WidgetCard title="Macros">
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
        {MACRO_RINGS.map(({ key, label, color }) => (
          <li key={key}><i style={{ background: color }} /><span className="macro-name">{label}</span> <b>{Math.round(eaten[key])}</b>{goals && <span className="muted">/{Math.round(goals[key])}</span>} g</li>
        ))}
      </ul>
    </div>
  </WidgetCard>
);

/** The next planned meal not logged yet, in a few words; tapping it opens exactly what to eat. */
export const NextMealWidget = ({ meal }: { meal: MealLog | undefined }) => {
  const kcal = meal?.planned ? mealNutrients(meal.planned)?.kcal : undefined;
  return (
    <WidgetCard title="Next meal" aside={meal?.planned?.time ? <span className="small muted">{meal.planned.time}</span> : undefined}>
      {meal ? <span className="next-meal-name">{meal.name}</span> : <span className="next-meal-name">All logged</span>}
      {meal?.planned && <Link className="next-meal-foods" to={`/food?meal=${meal.planned.id}`}>{mealTitle(meal.planned) || 'No foods yet'}</Link>}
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
    <WidgetCard title="Average day">
      <span className="widget-number">{days.length > 0 ? formatKcal(average.kcal) : '–'}</span>
      {days.length > 0 && <MacroLine n={average} />}
      <span className="small muted">{days.length > 0 ? `over ${days.length} of the last 7 days` : 'No food logged in the last 7 days'}</span>
    </WidgetCard>
  );
};

const SHOWN_FOODS = 4;

/** The foods logged last today. */
const EatenWidget = ({ day }: { day: CalorieDay }) => {
  const entries = day.meals.flatMap((m) => m.entries);
  return (
    <WidgetCard title="Eaten today" aside={<Link className="small" to="/tracker">All</Link>}>
      {entries.length === 0 && <span className="small muted">Nothing logged yet</span>}
      <ul className="widget-list">
        {entries.slice(-SHOWN_FOODS).reverse().map((e) => <li key={e.id}><span>{e.portion.food.name}</span><b>{formatKcal(portionNutrients(e.portion).kcal)}</b></li>)}
      </ul>
    </WidgetCard>
  );
};

const WaterWeekWidget = ({ date }: { date: LocalDate }) => {
  const days = useWeekOfFood(date);
  const bars = weekOf(date).map((d) => ({ key: d, value: days.find((x) => x.date === d)?.waterMl ?? 0, text: shortDayName(weekdayOf(d))[0]!, now: d === date }));
  const total = bars.reduce((ml, b) => ml + b.value, 0);
  return (
    <WidgetCard title="Water this week">
      <div><span className="widget-number">{formatLitres(total)}</span> <span className="small muted">L</span></div>
      <MiniBars label={`Water per day: ${bars.map((b) => `${formatLitres(b.value)} L`).join(', ')}`} bars={bars} />
    </WidgetCard>
  );
};

/** The ways to log food, without opening the round button. [link] adds to the meal for the time of day. */
const QuickAddWidget = ({ link }: { link: (extra?: string) => string }) => (
  <WidgetCard title="Add food">
    <div className="quick-add">
      <Link to={link()}>{Icons.search}Search</Link>
      <Link to={link('&scan=1')}>{Icons.scan}Scan</Link>
      <Link to={link().replace('/food/pick', '/food/photo')}>{Icons.camera}Photo</Link>
    </div>
  </WidgetCard>
);

/** Every widget about food but the full list of meals, which Today draws itself. */
export const foodWidgets = ({ date, day, goals, link }: {
  date: LocalDate; day: CalorieDay; goals: Nutrients | undefined; link: (extra?: string) => string;
}): WidgetKind[] => [
  { id: 'macros', group: 'Food', title: 'Macros', description: 'Protein, carbs and fat as rings that close at your goal', sizes: ['half', 'full'], render: () => <MacrosWidget eaten={day.eaten} goals={goals} /> },
  { id: 'quickAdd', group: 'Food', title: 'Add food', description: 'Search, scan or photograph what you eat', sizes: ['full', 'half'], render: () => <QuickAddWidget link={link} /> },
  { id: 'eaten', group: 'Food', title: 'Eaten today', description: 'The last foods you logged', sizes: ['full', 'half'], render: () => <EatenWidget day={day} /> },
  { id: 'calorieWeek', group: 'Food', title: 'Calories this week', description: 'Each day against your goal', sizes: ['full'], render: () => <CalorieWeekWidget date={date} goal={goals?.kcal} /> },
  { id: 'averageDay', group: 'Food', title: 'Average day', description: 'Calories and macros over the last 7 days', sizes: ['half', 'full'], render: () => <AverageDayWidget date={date} /> },
  { id: 'water', group: 'Food', title: 'Water', description: 'What you drank today, a glass at a time', sizes: ['half', 'full'], render: () => <WaterCard date={date} /> },
  { id: 'waterWeek', group: 'Food', title: 'Water this week', description: 'What you drank, day by day', sizes: ['half', 'full'], render: () => <WaterWeekWidget date={date} /> },
];
