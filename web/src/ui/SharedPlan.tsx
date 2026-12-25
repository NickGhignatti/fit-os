import { useLocation, useNavigate } from 'react-router-dom';
import { useContainer } from '../app/hooks';
import { mealNutrients, mealsOnDay, type DietPlan } from '../domain/diet';
import { copyDietPlan, copyTrainingPlan } from '../domain/copy';
import { daysOf } from '../domain/plan';
import { dietPlanSchema, trainingPlanSchema } from '../domain/schemas';
import { sessionOnDay, type TrainingPlan } from '../domain/trainingPlan';
import { t } from '../i18n';
import { readPlanLink, type LinkedPlan } from '../transfer/planLink';
import { dayName, formatKcal, mealLabel, setSummary } from './format';
import { useAsync, useToast } from './hooks';
import { Empty, Loading, PageHeader } from './kit';
import { LegalLinks } from './Legal';

const TrainingPreview = ({ plan }: { plan: TrainingPlan }) => (
  <>
    {daysOf(plan.recurrence).map((day) => {
      const session = sessionOnDay(plan, day);
      if (session.length === 0) return null;
      return (
        <section key={day} className="card" aria-label={dayName(day)}>
          {plan.recurrence === 'weekly' && <div className="title">{dayName(day)}</div>}
          {session.map((e) => (
            <div key={e.id} className="list-item" style={{ cursor: 'default' }}>
              <span className="grow"><span className="title">{e.name}</span><br /><span className="small muted">{setSummary(e.sets)}</span></span>
            </div>
          ))}
        </section>
      );
    })}
  </>
);

const DietPreview = ({ plan }: { plan: DietPlan }) => (
  <>
    {daysOf(plan.recurrence).map((day) => {
      const meals = mealsOnDay(plan, day);
      if (meals.length === 0) return null;
      return (
        <section key={day} className="card" aria-label={dayName(day)}>
          {plan.recurrence === 'weekly' && <div className="title">{dayName(day)}</div>}
          {meals.map((m) => {
            const n = mealNutrients(m);
            return (
              <div key={m.id} style={{ margin: '8px 0' }}>
                <div className="title">{mealLabel(m.name)} {n && <span className="muted">· {formatKcal(n.kcal)}</span>}</div>
                <div className="small muted">{m.foods.map((f) => f.name).join(', ') || t('sharedPlan.noFoods')}</div>
              </div>
            );
          })}
        </section>
      );
    })}
  </>
);

type Parsed = { kind: 'training'; plan: TrainingPlan } | { kind: 'diet'; plan: DietPlan } | null;

/** Content from a link is untrusted: it must be a valid plan before it is shown or copied. */
const parse = (plan: LinkedPlan): Parsed => {
  if (plan.kind === 'training') {
    const r = trainingPlanSchema.safeParse(plan.payload);
    return r.success ? { kind: 'training', plan: r.data } : null;
  }
  const r = dietPlanSchema.safeParse(plan.payload);
  return r.success ? { kind: 'diet', plan: r.data } : null;
};

const Preview = ({ parsed }: { parsed: NonNullable<Parsed> }) =>
  (parsed.kind === 'training' ? <TrainingPreview plan={parsed.plan} /> : <DietPreview plan={parsed.plan} />);

/** Saves a copy of someone else's plan, not in use, and opens it. */
const useCopyPlan = () => {
  const { repos } = useContainer();
  const navigate = useNavigate();
  const toast = useToast();
  return async (parsed: NonNullable<Parsed>) => {
    if (parsed.kind === 'training') {
      const copyOf = copyTrainingPlan(parsed.plan);
      await repos.trainingPlans.save(copyOf);
      toast(t('sharedPlan.copiedTraining', { name: copyOf.name }));
      navigate(`/workouts/plan/${copyOf.id}`);
    } else {
      const copyOf = copyDietPlan(parsed.plan);
      await repos.dietPlans.save(copyOf);
      toast(t('sharedPlan.copiedDiet', { name: copyOf.name }));
      navigate(`/food/plan/${copyOf.id}`);
    }
  };
};

/** Where a plan's link opens: shows the plan, and copies it only when asked. */
export const SharedPlanScreen = () => {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const copy = useCopyPlan();
  const result = useAsync(() => readPlanLink(hash), [hash]);
  if (result.state === 'loading') return <Loading />;
  const parsed = result.state === 'ready' && result.value ? parse(result.value) : null;
  const home = <button className="btn secondary" onClick={() => navigate('/', { replace: true })}>{t('sharedPlan.goToToday')}</button>;
  if (!parsed) return <><PageHeader title={t('sharedPlan.title')} /><Empty>{t('sharedPlan.broken')}</Empty>{home}</>;
  const training = parsed.kind === 'training';
  return (
    <>
      <PageHeader title={parsed.plan.name} subtitle={training ? t('sharedPlan.training') : t('sharedPlan.diet')} />
      {/* On an iPhone, links open in Safari, whose data is separate from the app on the Home Screen. */}
      {(navigator as { standalone?: boolean }).standalone === false && (
        <p className="small muted">{t('sharedPlan.homeScreen', { page: training ? t('app.workouts') : t('app.diet') })}</p>
      )}
      <Preview parsed={parsed} />
      <div className="stack">
        {/* The list goes under the copy, so that Back from there has somewhere to go. */}
        <button className="btn" onClick={() => { navigate(training ? '/workouts' : '/food', { replace: true }); void copy(parsed); }}>{training ? t('sharedPlan.copyTraining') : t('sharedPlan.copyDiet')}</button>
        {home}
      </div>
      <p className="small muted">{t('sharedPlan.disclaimer')} <LegalLinks />.</p>
    </>
  );
};
