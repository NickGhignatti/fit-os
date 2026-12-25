import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useContainer, useStream } from '../app/hooks';
import { lookUpBarcode, searchFoods, type ProductSearch } from '../domain/catalog';
import { asWeek, mealsOfWeek, packWeek, type PlannedFood } from '../domain/diet';
import { addFood } from '../domain/edit';
import { eaten, emptyDay, mealsToRepeat } from '../domain/foodLog';
import { isPackagedProduct, portionNutrients, portionOf, sum, type FoodItem, type Portion } from '../domain/nutrition';
import { addDays } from '../domain/plan';
import { nutrientsSchema } from '../domain/schemas';
import { logPortions, observeCalorieDay } from '../domain/useCases';
import { t } from '../i18n';
import { DEFAULT_MEALS, formatGrams, formatKcal, formatWeight, mealLabel, mealNamesOf, parseNumber, relativeDay, today } from './format';
import { useAsync, useToast } from './hooks';
import { Empty, Loading, MacroLine, Modal, PageHeader, RoundActions, useDebounced } from './kit';
import { ScannerDialog } from './Scanner';
import { Stepper } from './SetFields';

const SOURCE_LABEL = { crea: 'CREA', off: 'Open Food Facts', usda: 'USDA' } as const;
const sourceOf = (food: FoodItem) => {
  const source = food.id.split(':')[0];
  return source === 'custom' ? t('food.yourFood') : SOURCE_LABEL[source as keyof typeof SOURCE_LABEL];
};

const FoodRow = ({ food, favorite, onPick, onToggleFavorite }: {
  food: FoodItem; favorite: boolean; onPick: () => void; onToggleFavorite: () => void;
}) => (
  <div className="list-item" style={{ cursor: 'default' }}>
    <button className="grow" style={{ appearance: 'none', border: 0, background: 'none', textAlign: 'left', padding: 0, cursor: 'pointer', color: 'inherit' }} onClick={onPick}>
      <div className="title">{food.name}{food.brand ? <span className="muted"> · {food.brand}</span> : null}</div>
      <div className="small muted">{t('food.per100g', { kcal: formatKcal(food.per100g.kcal) })} · {sourceOf(food)}</div>
    </button>
    <button className="icon-btn" aria-label={t(favorite ? 'food.removeFavourite' : 'food.addFavourite', { food: food.name })}
      aria-pressed={favorite} onClick={onToggleFavorite}>{favorite ? '★' : '☆'}</button>
  </div>
);

/** How much of a food: grams, or a serving, with the nutrition shown live. With [grams] it changes a food already there; [usual] is where a new one starts. */
export const AmountDialog = ({ food, grams: current, usual, onSubmit, onDelete, onClose }: {
  food: FoodItem; grams?: number; usual?: number; onSubmit: (portion: Portion) => void; onDelete?: () => void; onClose: () => void;
}) => {
  const [text, setText] = useState(formatWeight(current ?? usual ?? food.servingGrams ?? 100));
  const grams = parseNumber(text);
  const valid = grams !== null && grams > 0 && grams <= 100_000;
  const nutrients = valid ? portionNutrients(portionOf(food, grams)) : null;
  return (
    <Modal title={food.name} onClose={onClose}>
      <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); if (valid) { onSubmit(portionOf(food, grams)); onClose(); } }}>
        <Stepper label={t('food.grams')} step={10} value={text} onChange={setText} />
        <div className="pills centered">
          <button type="button" className="pill" onClick={() => setText('100')}>100 g</button>
          {food.servingGrams && <button type="button" className="pill" onClick={() => setText(formatWeight(food.servingGrams!))}>{t('food.serving', { grams: formatGrams(food.servingGrams) })}</button>}
        </div>
        <div className="amount-total" aria-live="polite">
          <div><b>{nutrients ? Math.round(nutrients.kcal) : '–'}</b> <span className="muted">kcal</span></div>
          {nutrients && <MacroLine n={nutrients} />}
          <div className="small muted">{t('food.per100g', { kcal: formatKcal(food.per100g.kcal) })}</div>
        </div>
        <RoundActions label={t(current === undefined ? 'food.add' : 'common.save')} disabled={!valid} onDelete={onDelete} onClose={onClose} />
      </form>
    </Modal>
  );
};

const CustomFoodDialog = ({ initialName, onCreate, onClose }: {
  initialName: string; onCreate: (food: { name: string; kcal: number; protein: number; carbs: number; fat: number; serving: number | null }) => void; onClose: () => void;
}) => {
  const [v, setV] = useState({ name: initialName.slice(0, 200), kcal: '', protein: '', carbs: '', fat: '', serving: '' });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });
  const num = (t: string) => (t.trim() === '' ? 0 : parseNumber(t));
  const kcal = parseNumber(v.kcal);
  const nutrients = nutrientsSchema.safeParse({ kcal, protein: num(v.protein), carbs: num(v.carbs), fat: num(v.fat) }).data;
  const serving = v.serving.trim() === '' ? null : parseNumber(v.serving);
  const valid = v.name.trim() !== '' && nutrients !== undefined && (v.serving.trim() === '' || (serving !== null && serving > 0 && serving <= 5_000));
  const field = (label: string, key: keyof typeof v, mode: 'text' | 'decimal' = 'decimal') => (
    <label className="stack grow"><span className="small muted">{label}</span>
      <input className="field" inputMode={mode} maxLength={200} value={v[key]} onChange={set(key)} /></label>
  );
  return (
    <Modal title={t('food.newFood')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onCreate({ name: v.name.trim(), ...nutrients, serving });
        onClose();
      }}>
        <p className="small muted">{t('food.copyPer100g')}</p>
        {field(t('food.name'), 'name', 'text')}
        <div className="row">{field('kcal', 'kcal')}{field(t('food.proteinGrams'), 'protein')}</div>
        <div className="row">{field(t('food.carbsGrams'), 'carbs')}{field(t('food.fatGrams'), 'fat')}</div>
        {field(t('food.servingGrams'), 'serving')}
        <RoundActions label={t('food.create')} disabled={!valid} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** A food without nutrition data: only what is written about it. With [food] it changes one already there. */
export const TextFoodDialog = ({ food, onSubmit, onDelete, onClose }: {
  food?: PlannedFood; onSubmit: (name: string, quantity: string) => void; onDelete?: () => void; onClose: () => void;
}) => {
  const [name, setName] = useState(food?.name ?? '');
  const [quantity, setQuantity] = useState(food?.quantity ?? '');
  return (
    <Modal title={t(food ? 'food.editFood' : 'food.withoutNutrition')} onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onSubmit(name.trim(), quantity.trim()); onClose(); } }}>
        <label className="stack"><span className="small muted">{t('food.food')}</span>
          <input className="field" value={name} maxLength={200} autoFocus={!food} onChange={(e) => setName(e.target.value)} /></label>
        <label className="stack"><span className="small muted">{t('food.quantity')}</span>
          <input className="field" placeholder="80 g" maxLength={200} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label>
        <RoundActions label={t(food ? 'common.save' : 'food.add')} disabled={!name.trim()} onDelete={onDelete} deleteLabel={t('food.deleteFood')} onClose={onClose} />
      </form>
    </Modal>
  );
};

/** How far back a meal can be repeated from. */
const REPEAT_DAYS = 30;
const RECENT_FOODS = 10;

type Dialog =
  | { kind: 'amount'; food: FoodItem } | { kind: 'custom' } | { kind: 'text' } | { kind: 'scan' };

/**
 * Picks a food. `?date=…&meal=…` logs it as eaten, and stays for the next one; `?plan=ID&meal=MEALID` adds it to a diet plan's meal.
 */
export const FoodPicker = () => {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { repos } = useContainer();
  const toast = useToast();
  const date = params.get('date');
  const planId = params.get('plan');
  const meal = params.get('meal') ?? '';
  const forPlan = planId !== null;

  const [query, setQuery] = useState('');
  const debounced = useDebounced(query.trim());
  const [dialog, setDialog] = useState<Dialog | null>(params.get('scan') === '1' ? { kind: 'scan' } : null);
  const [notFound, setNotFound] = useState<string | null>(null);
  // a scanned code no database could give values for: the food the user creates gets it
  const [missing, setMissing] = useState<{ barcode: string; name: string; brand: string | null } | null>(null);
  // When logging, the meals of that day, to move the food to another one before picking it.
  const profile = useStream((c) => c.repos.profile.observeProfile());
  const names = profile ? mealNamesOf(profile) : DEFAULT_MEALS;
  const day = useStream((c) => observeCalorieDay(c.repos, date ?? '1970-01-01', names), [date, names.join('\n')]);
  const meals = day ? [...day.meals.map((m) => m.name), ...(day.meals.some((m) => m.name === meal) || !meal ? [] : [meal])] : [];
  const planned = useAsync(async () => (planId ? await repos.dietPlans.getPlan(planId) : undefined), [planId]);
  const plannedMeal = planned.state === 'ready' && planned.value ? mealsOfWeek(asWeek(planned.value)).find((m) => m.id === meal)?.name : undefined;
  const favorites = useStream((c) => c.repos.favorites.observeFavorites());
  const recent = useStream((c) => c.repos.foodLog.observeRecentPortions());
  const pastDays = useStream((c) => c.repos.foodLog.observeDays(addDays(date ?? '1970-01-01', -REPEAT_DAYS), addDays(date ?? '1970-01-01', -1)), [date]);
  const offline = useAsync(() => (debounced ? searchFoods(repos, debounced) : Promise.resolve([])), [debounced]);
  const online = useAsync<ProductSearch | null>(
    () => (debounced.length >= 3 ? repos.products.search(debounced) : Promise.resolve(null)),
    [debounced],
  );
  const favoriteIds = new Set((favorites ?? []).map((f) => f.id));

  // A typed barcode is looked up directly.
  const barcode = /^\d{8,14}$/.test(debounced) ? debounced : null;
  useEffect(() => {
    if (!barcode) return;
    let current = true;
    void lookUpBarcode(repos, barcode).then((r) => {
      if (!current) return;
      if (r.status === 'found') {
        setDialog({ kind: 'amount', food: r.product });
        return;
      }
      const known = r.status === 'not_found' ? r.known : undefined;
      setMissing({ barcode, name: known?.name ?? '', brand: known?.brand ?? null });
      setNotFound(known ? t('food.noValuesYet', { food: known.name })
        : r.status === 'not_found' ? t('food.noBarcode', { barcode }) : t('food.productsUnreachable'));
    });
    return () => {
      current = false;
    };
  }, [barcode, repos]);

  if (!date && !forPlan) return <Empty>{t('food.chooseWhere')}</Empty>;

  const pick = async (portion: Portion) => {
    if (isPackagedProduct(portion.food)) await repos.savedProducts.save(portion.food);
    if (forPlan) {
      await repos.transaction.run(async () => {
        const plan = await repos.dietPlans.getPlan(planId);
        if (plan) await repos.dietPlans.save(packWeek(addFood(asWeek(plan), meal, portion.food.name, '', portion)));
      });
      navigate(-1);
    } else if (date) {
      await logPortions(repos, date, meal, [portion]);
      setQuery('');
      setNotFound(null);
      setMissing(null);
      toast(t('food.added', { food: portion.food.name }));
    }
  };

  const repeat = async (portions: readonly Portion[]) => {
    if (!date) return;
    const count = await logPortions(repos, date, meal, portions);
    toast(t('dietPlan.loggedFoods', { count, meal: mealLabel(meal) }));
  };

  const addText = async (name: string, quantity: string) => {
    const plan = planId ? await repos.dietPlans.getPlan(planId) : undefined;
    if (plan) await repos.dietPlans.save(packWeek(addFood(asWeek(plan), meal, name, quantity, null)));
    navigate(-1);
  };

  const row = (food: FoodItem) => (
    <FoodRow key={food.id} food={food} favorite={favoriteIds.has(food.id)} onPick={() => setDialog({ kind: 'amount', food })}
      onToggleFavorite={() => void repos.favorites.setFavorite(food, !favoriteIds.has(food.id))} />
  );

  const logged = !forPlan && day ? day.entries.filter((e) => e.meal === meal) : [];
  const repeatable = date && !forPlan && day && pastDays ? mealsToRepeat(pastDays, { ...emptyDay(date), entries: day.entries }, meal) : [];
  const target = forPlan ? plannedMeal : meal;
  return (
    <>
      <PageHeader back title={target ? t('food.addTo', { meal: mealLabel(target) }) : t('food.addToMeal')} />
      {date && !forPlan && meals.length > 1 && (
        <div className="pills" role="radiogroup" aria-label={t('food.meal')}>
          {meals.map((name) => (
            <button key={name} role="radio" aria-checked={name === meal} className={`pill ${name === meal ? 'on' : ''}`}
              onClick={() => setParams({ date, meal: name }, { replace: true })}>
              {mealLabel(name)}
            </button>
          ))}
        </div>
      )}
      {logged.length > 0 && (
        <section className="card row" aria-label={mealLabel(meal)}>
          <div className="grow">
            <div className="title">{formatKcal(eaten(logged).kcal)}</div>
            <div className="small muted">{logged.map((e) => `${e.portion.food.name} ${formatGrams(e.portion.grams)}`).join(', ')}</div>
          </div>
          <button className="btn" onClick={() => navigate(-1)}>{t('common.done')}</button>
        </section>
      )}
      <div className="row">
        <input className="field grow" type="search" value={query} placeholder={t('food.searchHint')}
          aria-label={t('food.searchFoods')} onChange={(e) => { setQuery(e.target.value); setNotFound(null); setMissing(null); }} />
        <button className="btn secondary" onClick={() => setDialog({ kind: 'scan' })}>{t('food.scan')}</button>
        {date && !forPlan && (
          <button className="btn secondary" onClick={() => navigate(`/food/photo?date=${date}&meal=${encodeURIComponent(meal)}`, { replace: true })}>{t('food.photo')}</button>
        )}
      </div>
      {notFound && <p className="muted" role="alert">{notFound}</p>}
      {missing && (
        <div className="stack">
          <p className="small muted">{t('food.copyOnce')}</p>
          <button className="btn" onClick={() => setDialog({ kind: 'custom' })}>{t('food.addFromLabel')}</button>
        </div>
      )}

      {debounced === '' ? (
        <>
          {repeatable.length > 0 && (
            <>
              <h2>{t('food.repeat')}</h2>
              <section className="card" aria-label={t('food.repeat')}>
                {repeatable.map(({ date: on, portions }) => (
                  <button key={on} className="list-item" onClick={() => void repeat(portions)}>
                    <span className="grow">
                      <span className="title">{relativeDay(on, today())}</span>{' '}
                      <span className="small muted log-line">{portions.map((p) => `${p.food.name} ${formatGrams(p.grams)}`).join(', ')}</span>
                    </span>{' '}
                    <b>{formatKcal(sum(portions.map(portionNutrients)).kcal)}</b>
                  </button>
                ))}
              </section>
            </>
          )}
          {favorites && favorites.length > 0 && (<><h2>{t('food.favourites')}</h2><section className="card">{favorites.map(row)}</section></>)}
          {recent && recent.length > 0 && (<><h2>{t('food.recent')}</h2><section className="card">{recent.slice(0, RECENT_FOODS).map((p) => row(p.food))}</section></>)}
          {favorites?.length === 0 && recent?.length === 0 && (
            <Empty>{t('food.startHint')}</Empty>
          )}
        </>
      ) : (
        <>
          <h2>{t('food.foods')}</h2>
          {offline.state === 'loading' && <Loading />}
          {offline.state === 'failed' && <Empty>{t('food.tablesFailed')}</Empty>}
          {offline.state === 'ready' && offline.value.length === 0 && <p className="muted">{t('food.noMatch')}</p>}
          {offline.state === 'ready' && offline.value.length > 0 && <section className="card">{offline.value.slice(0, 50).map(row)}</section>}

          <h2>{t('food.packaged')}</h2>
          {debounced.length < 3 && <p className="muted small">{t('food.typeMore')}</p>}
          {online.state === 'loading' && debounced.length >= 3 && <Loading />}
          {online.state === 'ready' && online.value?.status === 'unavailable' && <p className="muted">{t('food.productsUnreachable')}</p>}
          {online.state === 'ready' && online.value?.status === 'results' && online.value.products.length === 0 && <p className="muted">{t('food.noPackaged')}</p>}
          {online.state === 'ready' && online.value?.status === 'results' && online.value.products.length > 0 && (
            <section className="card">{online.value.products.map(row)}</section>
          )}
        </>
      )}

      <div className="stack" style={{ marginTop: 16 }}>
        <button className="btn secondary" onClick={() => setDialog({ kind: 'custom' })}>{t('food.createFood')}</button>
        {forPlan && <button className="btn secondary" onClick={() => setDialog({ kind: 'text' })}>{t('food.withoutNutritionMore')}</button>}
      </div>
      <p className="small muted">{t('food.sources')}</p>

      {dialog?.kind === 'amount' && <AmountDialog food={dialog.food} usual={recent?.find((p) => p.food.id === dialog.food.id)?.grams} onClose={() => setDialog(null)} onSubmit={(p) => void pick(p)} />}
      {dialog?.kind === 'text' && <TextFoodDialog onClose={() => setDialog(null)} onSubmit={(n, q) => void addText(n, q)} />}
      {dialog?.kind === 'custom' && (
        <CustomFoodDialog initialName={missing ? missing.name : query.trim()} onClose={() => setDialog(null)}
          onCreate={(f) => void repos.customFoods.create(f.name, { kcal: f.kcal, protein: f.protein, carbs: f.carbs, fat: f.fat }, missing?.brand ?? null, f.serving, missing?.barcode)
            .then((food) => setDialog({ kind: 'amount', food }))} />
      )}
      {dialog?.kind === 'scan' && (
        <ScannerDialog title={t('food.scanBarcode')} onClose={() => setDialog(null)} onResult={(code) => {
          setDialog(null);
          setQuery(code);
        }} />
      )}
    </>
  );
};
