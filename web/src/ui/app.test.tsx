// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Blob as NodeBlob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { newDietPlan, newMeal, newTrainingPlan, newWorkout, putMeal } from '../domain/edit';
import { packWeek } from '../domain/diet';
import { addDays, daysOf, weekdayOf } from '../domain/plan';
import { defaultProfile } from '../domain/profile';
import { InMemoryTransferGateway } from '../transfer/gateway';
import { envelopeFile } from '../transfer/transfer';
import { WEEKDAYS, today } from './format';
import { restQuoteFor } from './restDay';
import { makeDevice, renderApp } from './testing';
import { Tables } from '../data/schema';

// jsdom lacks WebCrypto and Blob streams, which the transfer encryption needs; Node has both.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
globalThis.Blob = NodeBlob as unknown as typeof Blob;

afterEach(cleanup);

const dialog = (name: string | RegExp) => screen.findByRole('dialog', { name });

/** The daily-targets form, once loaded. The "Loading" dialog is another element, so look for the field before the dialog. */
const targetsForm = async () => {
  await screen.findByLabelText('Calories (kcal)');
  return dialog('Daily targets');
};

/** Opens a ⋮ menu or a + and picks an entry, like a user would. */
const chooseFromMenu = async (user: ReturnType<typeof userEvent.setup>, menu: string, entry: string | RegExp) => {
  await user.click(await screen.findByRole('button', { name: menu }));
  await user.click(await screen.findByRole('button', { name: entry }));
};

/** Opens "Add a workout" from the round button of Workouts and picks a way to add one. */
const addWorkout = async (user: ReturnType<typeof userEvent.setup>, entry: string) => {
  await chooseFromMenu(user, 'Workout actions', 'Add a workout');
  await user.click(within(await dialog('Add a workout')).getByRole('button', { name: entry }));
};

const firstFoodResult = async () => (await screen.findAllByRole('button', { name: /per 100 g/ }))[0]!;

describe('navigation', () => {
  it('opens on Today with the five tabs, and unknown addresses go back there', async () => {
    renderApp('/nowhere/at/all');
    expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument();
    const tabs = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(tabs.map((t) => t.textContent)).toEqual(['Today', 'Workouts', 'Diet', 'Tracker', 'Profile']);
  });

  it('hides the tab bar on detail screens and rejects a bad date', async () => {
    renderApp('/day/not-a-date');
    expect(await screen.findByText(/isn't a date/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  });
});

describe('the + on Today', () => {
  it('logs a weight, or goes to the food search', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/', device);

    await chooseFromMenu(user, 'Log food or weight', 'Weight');
    await user.type(await screen.findByLabelText('Weight (kg)'), '80');
    await user.click(within(await dialog('Weight')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Logged 80 kg')).toBeInTheDocument();

    await chooseFromMenu(user, 'Log food or weight', 'Search food');
    expect(await screen.findByLabelText('Search foods')).toBeInTheDocument();
  });
});

describe('choosing the meal for food from the +', () => {
  it('lets you move the food to another meal before picking it', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/', device);

    await chooseFromMenu(user, 'Log food or weight', 'Search food');
    const meals = await screen.findByRole('radiogroup', { name: 'Meal' });
    expect(within(meals).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Breakfast', 'Lunch', 'Snack', 'Dinner']);
    await user.click(within(meals).getByRole('radio', { name: 'Dinner' }));
    expect(within(meals).getByRole('radio', { name: 'Dinner' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: 'Add to Dinner' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Search foods'), 'mela');
    await user.click(await firstFoodResult());
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add' }));
    await waitFor(async () => expect((await device.repos.foodLog.getDay(today())).entries.map((e) => e.meal)).toEqual(['Dinner']));
  });
});

describe('what Today shows', () => {
  it('shows a rest day and leaves out meals on a day with nothing planned', async () => {
    const device = makeDevice();
    await device.repos.trainingPlans.save({ ...newTrainingPlan('Rest', 'weekly'), isActive: true }); // no session on any day
    renderApp('/', device);
    await screen.findByRole('region', { name: 'Energy consumed' });
    expect(within(screen.getByRole('region', { name: 'Rest day' })).getByText(restQuoteFor(today()))).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Meals' })).not.toBeInTheDocument();
    cleanup();

    await device.repos.trainingPlans.save({ ...newTrainingPlan('Legs', 'daily', { 0: [{ name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] }), isActive: true });
    renderApp('/', device);
    expect(await screen.findByRole('heading', { name: 'Training' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Legs' })).toBeInTheDocument();
  });
});

describe('a workout plan, from creation to a logged session', () => {
  it('builds a plan with a catalogue exercise, activates it, and ticks off sets on Today', async () => {
    const user = userEvent.setup();
    renderApp('/workouts');

    await addWorkout(user, 'New workout');
    const create = await dialog('New workout');
    await user.clear(within(create).getByLabelText('Name'));
    await user.type(within(create).getByLabelText('Name'), 'Push day');
    await user.click(within(create).getByRole('button', { name: 'Create' }));

    expect(await screen.findByRole('heading', { name: 'Push day' })).toBeInTheDocument();
    expect(screen.getByText(/No exercises yet/)).toBeInTheDocument();

    await chooseFromMenu(user, 'Add to this workout', 'Add exercise');
    await user.type(await screen.findByLabelText('Search exercises'), 'bench press');
    const results = await screen.findAllByRole('button', { name: /bench/i });
    await user.click(results[0]!);

    const add = await dialog('Add exercise');
    await user.click(within(add).getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/3 × 10/)).toBeInTheDocument();

    await chooseFromMenu(user, 'More options', 'Set as active');
    expect(await screen.findByText('Daily · Active')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('link', { name: 'Today' }));

    await user.click(await screen.findByRole('button', { name: 'Start Push day' }));
    expect(await screen.findByText('0/3 sets done')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Set 1 not done' }));
    expect(await screen.findByText('1/3 sets done')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set 1 done' })).not.toBeInTheDocument(); // a done set steps aside
    await user.click(screen.getByRole('button', { name: /1 set done · show/ }));
    await user.click(screen.getByRole('button', { name: 'Set 1 done' }));
    expect(await screen.findByText('0/3 sets done')).toBeInTheDocument();
  });

  it('edits a set that deviates from the plan', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.trainingPlans.save({ ...newTrainingPlan('Legs', 'daily', { 0: [{ name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] }), isActive: true });
    renderApp('/', device);

    await user.click(await screen.findByRole('button', { name: 'Start Legs' }));
    await user.click(await screen.findByRole('button', { name: /^Set 1 \d/ }));
    const editor = await dialog('Set 1');
    const actual = within(editor).getAllByLabelText('Reps')[1]!;
    await user.type(actual, '4');
    await user.click(within(editor).getByLabelText('Completed'));
    await user.click(within(editor).getByRole('button', { name: 'Save' }));

    await user.click(await screen.findByRole('button', { name: /Completed exercises/ })); // its only set is done, so it moved there
    expect(within(await dialog('Completed exercises')).getByText(/Did 4/)).toBeInTheDocument();
  });

  it('plans a timed hold and logs how long it was actually held', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plank = { name: 'Plank', notes: '', catalogId: null, sets: [{ reps: 1, weight: null, seconds: 45 }, { reps: 1, weight: null, seconds: 45 }] };
    await device.repos.trainingPlans.save({ ...newTrainingPlan('Core', 'daily', { 0: [plank] }), isActive: true });
    renderApp('/', device);

    await user.click(await screen.findByRole('button', { name: 'Start Core' }));
    expect(await screen.findByText(/2 × 45 s/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /^Set 1 45 s/ }));
    const editor = await dialog('Set 1');
    await user.type(within(editor).getAllByLabelText('Seconds')[1]!, '60');
    await user.click(within(editor).getByLabelText('Completed'));
    await user.click(within(editor).getByRole('button', { name: 'Save' }));

    await user.click(await screen.findByRole('button', { name: /1 set done · show/ }));
    expect(await screen.findByText(/Did 1m/)).toBeInTheDocument();
  });

  it('shows a deleted plan as gone instead of loading forever', async () => {
    const device = makeDevice();
    renderApp('/workouts/plan/missing', device);
    expect(await screen.findByText(/no longer exists/)).toBeInTheDocument();
  });
});

describe('a diet, from creation to a logged meal', () => {
  it('plans a meal with a real food, logs it as planned, and lists it on Today', async () => {
    const user = userEvent.setup();
    renderApp('/food');

    await user.click(await screen.findByRole('button', { name: 'Create your first diet' }));
    const create = await dialog('New diet');
    await user.clear(within(create).getByLabelText('Name'));
    await user.type(within(create).getByLabelText('Name'), 'Cut');
    await user.click(within(create).getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('heading', { name: 'Cut' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Follow this diet/ })).toBeChecked(); // the first one is followed right away
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Breakfast', 'Lunch', 'Snack', 'Dinner']);
    expect(screen.getByRole('region', { name: 'Lunch' })).toHaveTextContent('13:00 · Every day');

    await user.click(screen.getByRole('link', { name: 'Lunch' }));
    await user.click(within(await dialog('Lunch')).getByRole('link', { name: 'Add food' }));
    expect(await screen.findByRole('heading', { name: 'Add to Lunch' })).toBeInTheDocument();
    await user.type(await screen.findByLabelText('Search foods'), 'pollo');
    await user.click(await firstFoodResult());

    const amount = await screen.findByRole('dialog');
    const grams = within(amount).getByLabelText('Grams');
    await user.clear(grams);
    await user.type(grams, '150');
    await user.click(within(amount).getByRole('button', { name: 'Add' }));

    const sheet = await dialog('Lunch'); // back on the meal, with the food in it
    expect(await within(sheet).findByRole('button', { name: /150 g \d+ kcal/ })).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(await screen.findByRole('region', { name: 'Diet total' })).toHaveTextContent(/\d+ kcal every day/);

    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('region', { name: 'What to eat today' })).toHaveTextContent('0 of 4 logged');
    await user.click(await screen.findByRole('link', { name: 'Today' }));
    const meals = await screen.findByRole('region', { name: 'Nutrition checklist' });
    expect(within(meals).getByText('Lunch')).toBeInTheDocument();
    expect(within(meals).queryByRole('button')).not.toBeInTheDocument(); // a list only: food is added elsewhere

    await user.click(screen.getByRole('link', { name: 'Diet' }));
    await user.click(await screen.findByRole('button', { name: 'Log Lunch as planned' }));
    expect(await screen.findByText(/Logged 1 food as Lunch/)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Tracker' }));
    const eaten = await screen.findByRole('region', { name: 'Eaten' });
    expect(within(await within(eaten).findByRole('region', { name: 'Lunch' })).getByRole('button', { name: /150 g \d+ kcal/ })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Today' }));
    expect(await screen.findByText('Logged')).toBeInTheDocument();
  });

  it("sums up today's meals, logs one, and gives some days a different one", async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const chicken = { id: 'crea:1' as const, name: 'Pollo', brand: null, per100g: { kcal: 110, protein: 23, carbs: 0, fat: 1.5 }, servingGrams: null };
    const lunch = { ...newMeal('Lunch', '13:00'), foods: [{ id: 'f', name: 'Pollo', quantity: '', portion: { food: chicken, grams: 200 } }] };
    const plan = { ...packWeek(putMeal(newDietPlan('Cut'), lunch, daysOf('weekly'))), isActive: true };
    await device.repos.dietPlans.save(plan);
    renderApp('/food', device);
    const now = today();
    const card = await screen.findByRole('region', { name: 'Lunch' });
    expect(card).toHaveTextContent('220 kcal · P 46 g');
    await user.click(await within(card).findByRole('button', { name: 'Log Lunch as planned' }));
    await user.click(await within(card).findByRole('button', { name: 'Undo Lunch' })); // as planned, so one tap takes it back
    await waitFor(async () => expect((await device.repos.foodLog.getDay(now)).entries).toEqual([]));

    const byHand = { id: 'e', meal: 'Lunch', portion: { food: chicken, grams: 90 } };
    await device.repos.foodLog.saveDay({ date: now, entries: [byHand, { ...byHand, id: 's', meal: 'Snack' }] });
    await user.click(await within(card).findByRole('button', { name: 'Undo Lunch' }));
    expect((await device.repos.foodLog.getDay(now)).entries).toHaveLength(2); // logged by hand: asks first
    await user.click(within(await dialog('Undo Lunch?')).getByRole('button', { name: 'Remove' }));
    await waitFor(async () => expect((await device.repos.foodLog.getDay(now)).entries).toMatchObject([{ meal: 'Snack' }]));
    await device.repos.foodLog.saveDay({ date: now, entries: [] });

    await user.click(await within(card).findByRole('button', { name: 'Log Lunch as planned' }));
    expect(await within(card).findByRole('button', { name: 'Undo Lunch' })).toBeInTheDocument();
    expect((await device.repos.foodLog.getDay(now)).entries).toMatchObject([{ meal: 'Lunch', portion: { grams: 200 } }]);
    expect(screen.getByText('1 of 1 logged')).toBeInTheDocument();

    await user.click(within(card).getByRole('link', { name: 'Pollo' })); // its title says what it is
    expect(await dialog('Lunch')).toHaveTextContent('200 g'); // and opening it, exactly how much
    await user.click(within(await dialog('Lunch')).getByRole('button', { name: 'Make it different on some days' }));
    const split = await dialog('A different Lunch');
    await user.click(within(split).getByRole('button', { name: 'Saturday' }));
    await user.click(within(split).getByRole('button', { name: 'Sunday' }));
    await user.click(within(split).getByRole('button', { name: 'Continue' }));
    const own = await dialog('Lunch');
    expect(await within(own).findByText('13:00 · Sat, Sun')).toBeInTheDocument();
    await user.click(within(own).getByRole('button', { name: /Pollo/ }));
    const amount = await dialog('Pollo');
    await user.click(within(amount).getByRole('button', { name: 'More: Grams' }));
    await user.click(within(amount).getByRole('button', { name: 'Save' }));
    const gramsOn = async (day: number) => (await device.repos.dietPlans.getPlan(plan.id))!.meals[day]![0]!.foods[0]!.portion!.grams;
    await waitFor(async () => expect(await gramsOn(7)).toBe(210));
    expect(await gramsOn(1)).toBe(200);
  });

  it('adds a meal on the days that have none by its name, and warns before taking its place', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = putMeal(newDietPlan('Cut'), newMeal('Lunch', '13:00'), [1, 2, 3]);
    await device.repos.dietPlans.save(plan);
    renderApp(`/food/plan/${plan.id}`, device);

    await chooseFromMenu(user, 'Add to this diet', 'Add meal');
    const form = await dialog('Add meal');
    await user.click(within(form).getByRole('button', { name: 'Lunch' }));
    expect(within(form).getByText('Thu, Fri, Sat, Sun')).toBeInTheDocument();
    expect(within(form).getByLabelText('Time')).toHaveValue('13:00');
    await user.click(within(form).getByRole('button', { name: 'Monday' }));
    expect(within(form).getByText(/Replaces the Lunch already planned: Monday/)).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Add' }));

    expect(await within(await dialog('Lunch')).findByText(/Mon, Thu, Fri, Sat, Sun/)).toBeInTheDocument();
    const saved = (await device.repos.dietPlans.getPlan(plan.id))!;
    expect(daysOf('weekly').map((d) => saved.meals[d]!.length)).toEqual(Array(7).fill(1));
  });
});

describe('the calorie tracker', () => {
  it('logs a food, changes its grams, and removes it', async () => {
    const user = userEvent.setup();
    renderApp('/tracker');
    await chooseFromMenu(user, 'Log food', /Search food/);
    await user.type(await screen.findByLabelText('Search foods'), 'mela');
    await user.click(await firstFoodResult());
    const amount = await screen.findByRole('dialog');
    await user.click(within(amount).getByRole('button', { name: 'Add' }));

    const entry = await screen.findByRole('button', { name: /g \d+ kcal/ });
    await user.click(entry);
    const edit = await screen.findByRole('dialog');
    const grams = within(edit).getByLabelText('Grams');
    await user.clear(grams);
    await user.type(grams, '200');
    await user.click(within(edit).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: /200 g \d+ kcal/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /200 g/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    // "Pending" was already on screen for the other meals, so it proves nothing: wait for the entry itself to go.
    await waitFor(() => expect(screen.queryByText(/200 g/)).not.toBeInTheDocument());
  });

  it('creates a custom food and logs it', async () => {
    const user = userEvent.setup();
    renderApp('/food/pick?date=2026-10-14&meal=Snack');
    await user.type(await screen.findByLabelText('Search foods'), 'Barretta');
    await user.click(screen.getByRole('button', { name: 'Create a food…' }));
    const form = await dialog('New food');
    await user.type(within(form).getByLabelText('kcal'), '400');
    await user.type(within(form).getByLabelText('Protein g'), '20');
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    const amount = await dialog('Barretta');
    expect(amount).toHaveTextContent('400 kcal per 100 g');
  });

  it('says so when a barcode is unknown offline, and finds it next time once added from the label', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/food/pick?date=2026-10-14&meal=Snack', device);
    await user.type(await screen.findByLabelText('Search foods'), '8076800195057');
    expect(await screen.findByText(/Can't reach the product databases/, { selector: '[role=alert]' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add it from the label…' }));
    const form = await dialog('New food');
    await user.type(within(form).getByLabelText('Name'), 'Spaghetti');
    await user.type(within(form).getByLabelText('kcal'), '359');
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    await dialog('Spaghetti');

    cleanup();
    renderApp('/food/pick?date=2026-10-14&meal=Snack', device);
    await user.type(await screen.findByLabelText('Search foods'), '8076800195057');
    expect(await dialog('Spaghetti')).toHaveTextContent('359 kcal per 100 g');
  });

  it('lists each food with its macros by meal, and opens another day from the week', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const chicken = { id: 'crea:1' as const, name: 'Pollo', brand: null, per100g: { kcal: 110, protein: 23, carbs: 0, fat: 1.5 }, servingGrams: null };
    const log = (date: string, meal: string, grams: number) => device.repos.foodLog.saveDay({ date, entries: [{ id: date, meal, portion: { food: chicken, grams } }] });
    await log('2026-10-05', 'Lunch', 200); // a Monday
    await log('2026-10-07', 'Late snack', 100);
    await log('2026-10-12', 'Lunch', 300); // the week after
    renderApp('/tracker?date=2026-10-07', device);

    const eaten = await screen.findByRole('region', { name: 'Eaten' });
    expect(within(eaten).getAllByRole('region').map((r) => r.getAttribute('aria-label'))).toEqual(['Late snack']); // only what was eaten
    const week = within(screen.getByRole('region', { name: 'Calories this week' }));
    expect(week.getAllByRole('button').map((b) => /: (\d+) kcal/.exec(b.getAttribute('aria-label')!)![1])).toEqual(['220', '0', '110', '0', '0', '0', '0']);

    await user.click(week.getByRole('button', { name: /220 kcal/ }));
    const lunch = await within(eaten).findByRole('region', { name: 'Lunch' }); // the page stays, only its day changes
    expect(within(lunch).getByRole('button')).toHaveTextContent('Pollo 200 g 220 kcal P 46 gC 0 gF 3 g');
    expect(week.getByRole('button', { name: /220 kcal/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('custom daily targets', () => {
  it('sets calories and macros from the pencil on the Tracker, and shows progress against them', async () => {
    const user = userEvent.setup();
    renderApp('/tracker');
    expect(await screen.findByText(/Set up your profile/)).toBeInTheDocument(); // nothing known yet

    await user.click(screen.getByRole('button', { name: 'Edit daily targets' }));
    const form = await targetsForm();
    await user.type(within(form).getByLabelText('Calories (kcal)'), '2200');
    await user.type(within(form).getByLabelText('Protein (g)'), '160');
    await user.type(within(form).getByLabelText('Fat (g)'), '70');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const card = await screen.findByRole('region', { name: 'Daily energy balance' });
    await waitFor(() => expect(card).toHaveTextContent('of 2200 goal'));
    expect(card).toHaveTextContent('2200 kcal left');
    expect(card).toHaveTextContent('0 / 160 g'); // protein, as typed
    expect(card).toHaveTextContent('0 / 70 g'); // fat, as typed
    // carbs are what is left: (2200 − 160·4 − 70·9) / 4 = 232.5, shown rounded
    expect(card).toHaveTextContent(/0 \/ 23[23] g/);
    expect(within(card).getByRole('progressbar', { name: 'Protein eaten' })).toBeInTheDocument();
  });

  it('shows the automatic value as a hint, reflects it back when reopened, and resets', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.profile.saveProfile({
      sex: 'male', birthDate: '1996-01-01', heightCm: 180, activity: 'moderate', pace: 'maintain',
      customKcal: null, customProtein: null, customCarbs: null, customFat: null, mealNames: null,
    });
    await device.repos.profile.setWeight('2026-10-01', 80);
    renderApp('/tracker', device);

    await user.click(await screen.findByRole('button', { name: 'Edit daily targets' }));
    const form = await targetsForm();
    expect(within(form).getByLabelText('Protein (g)')).toHaveAttribute('placeholder', '144');
    expect(within(form).getByRole('button', { name: 'Reset to automatic' })).toBeDisabled();

    // a slider sets its own macro, the automatic ones make room, and Auto gives it back
    const carbs = Number(within(form).getByLabelText('Carbs (g)').getAttribute('placeholder'));
    fireEvent.change(within(form).getByLabelText('Protein slider'), { target: { value: '200' } });
    expect(within(form).getByLabelText('Protein (g)')).toHaveValue('200');
    expect(Number(within(form).getByLabelText('Carbs (g)').getAttribute('placeholder'))).toBe(carbs - 56);
    await user.click(within(form).getByRole('button', { name: 'Automatic protein' }));
    expect(within(form).getByLabelText('Protein (g)')).toHaveValue('');
    await user.click(within(form).getByRole('button', { name: 'More: Calories' }));
    expect(within(form).getByLabelText('Calories (kcal)')).toHaveValue('2800'); // from 2759, on to the next fifty
    await user.click(within(form).getByRole('button', { name: 'Automatic calories' }));

    await user.type(within(form).getByLabelText('Protein (g)'), '200');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Daily energy balance' })).toHaveTextContent('0 / 200 g'));

    await user.click(screen.getByRole('button', { name: 'Edit daily targets' }));
    const again = await targetsForm();
    expect(within(again).getByLabelText('Protein (g)')).toHaveValue('200');
    expect(within(again).getByLabelText('Calories (kcal)')).toHaveValue(''); // still automatic
    await user.click(within(again).getByRole('button', { name: 'Reset to automatic' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Daily energy balance' })).toHaveTextContent('0 / 144 g'));
  });

  it('refuses out-of-range numbers and explains what the macros add up to', async () => {
    const user = userEvent.setup();
    renderApp('/tracker');
    await user.click(await screen.findByRole('button', { name: 'Edit daily targets' }));
    const form = await targetsForm();

    await user.type(within(form).getByLabelText('Calories (kcal)'), '50');
    expect(within(form).getByText(/Between 500 and 10000 kcal/)).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(within(form).getByLabelText('Calories (kcal)'));

    await user.type(within(form).getByLabelText('Protein (g)'), '150');
    await user.type(within(form).getByLabelText('Carbs (g)'), '250');
    await user.type(within(form).getByLabelText('Fat (g)'), '70');
    expect(within(form).getByLabelText('Calories (kcal)')).toHaveAttribute('placeholder', '2230'); // from the macros
    await user.type(within(form).getByLabelText('Calories (kcal)'), '3000');
    expect(within(form).getByRole('status')).toHaveTextContent('Your macros add up to 2230 kcal, which differs from 3000 kcal.');
    await user.clear(within(form).getByLabelText('Calories (kcal)'));
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('of 2230 goal')).toBeInTheDocument();
  });
});

describe('the profile', () => {
  it('works out a daily goal from the profile and a weigh-in logged on Diet', async () => {
    const user = userEvent.setup();
    renderApp('/profile');
    await user.click(await screen.findByRole('button', { name: 'Set up profile' }));
    const form = await dialog('Edit profile');
    await user.click(within(form).getByRole('radio', { name: 'Male' }));
    fireEvent.change(within(form).getByRole('slider', { name: 'Goal' }), { target: { value: '0' } });
    fireEvent.change(within(form).getByLabelText('Birth date'), { target: { value: '1996-01-01' } });
    await user.type(within(form).getByLabelText('Height (cm)'), '180');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('button', { name: 'Edit profile' })).toHaveTextContent(/180 cm.*Lose 0.75 kg a week/);

    await user.click(screen.getByRole('link', { name: 'Diet' }));
    await chooseFromMenu(user, 'Diet actions', 'Log weight');
    await user.type(await screen.findByLabelText('Weight (kg)'), '80');
    await user.click(within(await dialog('Weight')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Logged 80 kg')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Tracker' }));
    expect(await screen.findByText(/^of \d+ goal$/)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Diet' }));
    expect(await screen.findByRole('region', { name: 'Weight' })).toHaveTextContent('80 kg');

    // more than weight: the arrow opens what a body-composition scale reports
    await chooseFromMenu(user, 'Diet actions', 'Log weight');
    const sheet = await dialog('Weight');
    await user.type(within(sheet).getByLabelText('Weight (kg)'), '79.6');
    expect(within(sheet).queryByLabelText('Body fat (%)')).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /More measurements/ }));
    await user.type(within(sheet).getByLabelText('Body fat (%)'), '180'); // not a body fat
    expect(within(sheet).getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.clear(within(sheet).getByLabelText('Body fat (%)'));
    await user.type(within(sheet).getByLabelText('Body fat (%)'), '18.5');
    await user.type(within(sheet).getByLabelText('Muscle mass (kg)'), '62');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Logged 79.6 kg and 2 more measures')).toBeInTheDocument();
    // each measure has its own chart card in Stats
    await user.click(await screen.findByRole('link', { name: 'Stats' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Body fat' })).toHaveTextContent('18.5%'));
    expect(screen.getByRole('region', { name: 'Muscle mass' })).toHaveTextContent('62 kg');
  });
});

describe('moving a plan to another device', () => {
  it('sends it with a one-time code and receives it on a second device', async () => {
    const user = userEvent.setup();
    const server = new InMemoryTransferGateway();

    const phone = makeDevice(server);
    const plan = newTrainingPlan('Strength', 'daily', { 0: [{ name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] });
    await phone.repos.trainingPlans.save(plan);
    const first = renderApp(`/workouts/plan/${plan.id}`, phone);

    await chooseFromMenu(user, 'Share', /Send with a code/);
    await user.click(within(await dialog(/Send this workout plan/)).getByRole('button', { name: 'Create code' }));
    const code = (await screen.findByLabelText('Transfer code')).textContent!;
    expect(code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    expect(server.size).toBe(1);
    first.unmount();

    const laptop = makeDevice(server);
    renderApp('/workouts', laptop);
    await addWorkout(user, 'Receive from another device');
    const receive = await dialog('Receive from another device');
    await user.type(within(receive).getByLabelText('Transfer code'), code.toLowerCase());
    await user.click(within(receive).getByRole('button', { name: 'Receive' }));

    expect(await screen.findByText(/Imported workout plan “Strength”/)).toBeInTheDocument();
    await chooseFromMenu(user, 'Workout actions', 'Your workouts');
    expect(await within(await dialog('Your workouts')).findByRole('link', { name: /Strength/ })).toBeInTheDocument();
    expect(server.size).toBe(0);
  }, 20_000);

  it('explains a wrong or already used code', async () => {
    const user = userEvent.setup();
    renderApp('/workouts', makeDevice(new InMemoryTransferGateway()));
    await addWorkout(user, 'Receive from another device');
    const receive = await dialog('Receive from another device');
    await user.type(within(receive).getByLabelText('Transfer code'), 'K7QM2-X9RTA');
    await user.click(within(receive).getByRole('button', { name: 'Receive' }));
    expect(await within(receive).findByRole('alert')).toHaveTextContent(/No transfer found/);

    await user.clear(within(receive).getByLabelText('Transfer code'));
    await user.type(within(receive).getByLabelText('Transfer code'), 'nope');
    await user.click(within(receive).getByRole('button', { name: 'Receive' }));
    expect(await within(receive).findByRole('alert')).toHaveTextContent(/doesn't look like a code/);
  }, 20_000);

  it('turns sending off when the build has no Supabase', async () => {
    const user = userEvent.setup();
    renderApp('/workouts', makeDevice(null));
    await chooseFromMenu(user, 'Workout actions', 'Add a workout');
    expect(screen.getByRole('button', { name: 'Receive from another device' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('link', { name: 'Diet' }));
  });
});

describe('staying on the same day of a weekly plan', () => {
  it('returns to the chosen weekday after adding an exercise, instead of Monday', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Split', 'weekly');
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);

    await chooseFromMenu(user, 'Add to this workout', 'Add a day');
    await user.click(within(await dialog('Add a day')).getByRole('button', { name: 'Wednesday' }));
    expect(await screen.findByRole('heading', { name: 'Split - Wednesday' })).toBeInTheDocument();

    await chooseFromMenu(user, 'Add to this workout', 'Add exercise');
    await user.type(await screen.findByLabelText('Search exercises'), 'squat');
    await user.click((await screen.findAllByRole('button', { name: /squat/i }))[0]!);
    await user.click(within(await dialog('Add exercise')).getByRole('button', { name: 'Add' }));

    // back on the plan: still Wednesday, and the exercise is there
    expect(await screen.findByText(/3 × 10/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Split - Wednesday' })).toBeInTheDocument();
    const saved = (await device.repos.trainingPlans.getPlan(plan.id))!;
    expect(Object.keys(saved.sessions)).toEqual(['3']); // it went into Wednesday
  });

  it('opens on the day in the address, and falls back to the whole week for a bad one', async () => {
    const device = makeDevice();
    const plan = newTrainingPlan('Split', 'weekly', { 2: [{ name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] });
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}?day=5`, device);
    expect(await screen.findByRole('heading', { name: 'Split - Friday' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    cleanup();

    renderApp(`/workouts/plan/${plan.id}?day=99`, device);
    expect(await screen.findByRole('heading', { name: 'Split' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tuesday' })).toBeInTheDocument();
    cleanup();

    const daily = newTrainingPlan('Daily', 'daily');
    await device.repos.trainingPlans.save(daily);
    renderApp(`/workouts/plan/${daily.id}?day=3`, device); // a daily plan has no weekdays
    expect(await screen.findByRole('heading', { name: 'Daily' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByText(/No exercises yet/)).toBeInTheDocument();
  });
});

describe('following several workouts at once', () => {
  const exercise = (name: string) => ({ name, notes: '', catalogId: null, sets: [{ reps: 10, weight: null }] });
  const twoPlans = async () => {
    const device = makeDevice();
    await device.repos.trainingPlans.save(newTrainingPlan('Lifting', 'daily', { 0: [exercise('Squat')] }));
    await device.repos.trainingPlans.save(newTrainingPlan('Volleyball', 'daily', { 0: [exercise('Pogo jump')] }));
    return device;
  };

  const cardToday = async (name: string) =>
    within(await screen.findByRole('region', { name: WEEKDAYS[weekdayOf(today()) - 1] })).findByRole('region', { name });

  it('lets you switch on a second workout without switching off the first', async () => {
    const user = userEvent.setup();
    renderApp('/workouts', await twoPlans());

    await chooseFromMenu(user, 'Workout actions', 'Your workouts');
    const list = await dialog('Your workouts');
    await user.click(within(list).getByRole('checkbox', { name: 'Lifting active' }));
    await user.click(within(list).getByRole('checkbox', { name: 'Volleyball active' }));
    await user.keyboard('{Escape}');

    const week = await screen.findByRole('region', { name: 'This week' });
    await waitFor(() => expect(week).toHaveTextContent(/Lifting.*Volleyball/));
    for (const name of ['Lifting', 'Volleyball']) {
      expect(within(await cardToday(name)).getByRole('button', { name: `Start today's session of ${name}` })).toBeInTheDocument();
    }

    await chooseFromMenu(user, 'Workout actions', 'Your workouts');
    await user.click(within(await dialog('Your workouts')).getByRole('checkbox', { name: 'Lifting active' })); // turning one off leaves the other
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('region', { name: 'This week' })).not.toHaveTextContent('Lifting'));
    expect(screen.getByRole('region', { name: 'This week' })).toHaveTextContent('Volleyball');
  });

  it('lists each plan to do on Today, and finishing one does not tick the other', async () => {
    const user = userEvent.setup();
    const device = await twoPlans();
    for (const plan of (await device.store.direct.list(Tables.trainingPlans))) await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/', device);

    const todo = await screen.findByRole('region', { name: 'Training to do' });
    expect(within(todo).getByRole('button', { name: 'Start Lifting' })).toBeInTheDocument();
    expect(within(within(todo).getByRole('tablist', { name: 'Sessions to do' })).getAllByRole('tab')).toHaveLength(2); // side by side, not stacked

    await user.click(within(todo).getByRole('button', { name: 'Start Volleyball' })); // opens that workout, on its own
    expect(await screen.findByRole('region', { name: 'Volleyball' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Volleyball' })).toBeInTheDocument();
    expect(screen.queryByText(/Lifting/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Set 1 not done' }));
    await screen.findByText('1/1 sets done');

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'Start Lifting' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start Volleyball' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue Volleyball' })).not.toBeInTheDocument(); // done, nothing left
  });

  it('shows the week of every plan together as a circle per day', async () => {
    const user = userEvent.setup();
    const device = await twoPlans();
    for (const plan of await device.store.direct.list(Tables.trainingPlans)) await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/', device);

    const week = await screen.findByRole('region', { name: 'Training week' });
    expect(week).toHaveTextContent('0 of 14 sessions');
    expect(within(week).getAllByRole('link', { name: /, 0% done$/ })).toHaveLength(7);

    await user.click(screen.getByRole('button', { name: 'Start Volleyball' }));
    await user.click(await screen.findByRole('button', { name: 'Set 1 not done' }));
    await screen.findByText('1/1 sets done');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Training week' })).toHaveTextContent('1 of 14 sessions'));
    expect(screen.getByRole('link', { name: /, 50% done$/ })).toHaveAttribute('href', `/workouts?date=${today()}`); // Lifting is still to do
  });

  it('can start both on the same day, and goes back to an unfinished one', async () => {
    const user = userEvent.setup();
    const device = await twoPlans();
    for (const plan of await device.store.direct.list(Tables.trainingPlans)) await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/', device);

    await user.click(await screen.findByRole('button', { name: 'Start Lifting' }));
    await screen.findByRole('region', { name: 'Lifting' });
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(await screen.findByRole('button', { name: 'Start Volleyball' }));

    expect(await screen.findByRole('region', { name: 'Volleyball' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Lifting' })).not.toBeInTheDocument();
    expect(await device.store.direct.count('workouts')).toBe(2);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('link', { name: 'Continue Lifting' })).toHaveAttribute('href', expect.stringMatching(/^\/day\//));
    expect(screen.getByRole('link', { name: 'Continue Volleyball' })).toBeInTheDocument();
  });

  it('lists only what was logged on a day, and says so when an opened workout is deleted', async () => {
    const user = userEvent.setup();
    const device = await twoPlans();
    for (const plan of await device.store.direct.list(Tables.trainingPlans)) await device.repos.trainingPlans.setPlanActive(plan.id, true);
    const workout = newWorkout(today(), 'Legs');
    await device.repos.workouts.save(workout);
    const page = renderApp(`/day/${today()}`, device);
    expect(await screen.findByRole('region', { name: 'Legs' })).toBeInTheDocument();
    expect(screen.queryByText(/Lifting|Volleyball/)).not.toBeInTheDocument(); // planned, not started
    page.unmount();

    renderApp(`/day/${today()}?workout=${workout.id}`, device);
    await chooseFromMenu(user, 'More options', 'Delete');
    await user.click(within(await dialog('Delete workout?')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/This workout no longer exists/)).toBeInTheDocument();
  });

  it('gives each workout of the day its own card, and only its own play button goes on to continue', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    for (const plan of [newTrainingPlan('Lifting', 'daily', { 0: [exercise('Squat')] }), newTrainingPlan('Volleyball', 'daily', { 0: [exercise('Pogo jump')] })]) {
      await device.repos.trainingPlans.save(plan);
      await device.repos.trainingPlans.setPlanActive(plan.id, true);
    }
    renderApp('/workouts', device);

    const lifting = await cardToday('Lifting');
    expect(lifting).toHaveTextContent('Squat');
    expect(lifting).not.toHaveTextContent('Pogo jump');
    await user.click(within(lifting).getByRole('button', { name: "Start today's session of Lifting" }));

    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('link', { name: 'Continue Lifting' })).toHaveAttribute('href', expect.stringContaining(`/day/${today()}?workout=`));
    expect(screen.getByRole('button', { name: "Start today's session of Volleyball" })).toBeInTheDocument();
  });

  it('shows only the days on top, and a check instead of play once a workout is done', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Lifting', 'daily', { 0: [exercise('Squat')] });
    await device.repos.trainingPlans.save(plan);
    await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/workouts', device);

    const lifting = await cardToday('Lifting');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(new RegExp(`^\\w{3} ${new Date().getDate()}$`));
    expect(screen.getAllByRole('tab')).toHaveLength(7);
    expect(lifting).not.toHaveTextContent(/up next|%|sets/i);

    await user.click(within(lifting).getByRole('button', { name: "Start today's session of Lifting" }));
    await user.click(await screen.findByRole('button', { name: 'Set 1 not done' }));
    await screen.findByText('1/1 sets done');
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await within(await cardToday('Lifting')).findByRole('img', { name: 'Done' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Continue Lifting' })).not.toBeInTheDocument();
  });

  it('opens the library and saves a record from the round button', async () => {
    const user = userEvent.setup();
    renderApp('/workouts');
    await chooseFromMenu(user, 'Workout actions', 'Library');
    expect(await screen.findByLabelText('Search exercises')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));

    await chooseFromMenu(user, 'Workout actions', 'Save a record');
    const form = await dialog('Log progress');
    await user.type(within(form).getByLabelText('Exercise'), 'Back squat');
    await user.type(within(form).getByLabelText('Weight (kg)'), '100');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    await screen.findByText('Progress saved');

    await chooseFromMenu(user, 'Workout actions', 'Progress');
    expect(await screen.findByRole('region', { name: 'Progress' })).toHaveTextContent('100 kg');
  });

  it('opens only the tapped workout, exercise by exercise, and Back closes it', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const squat = { name: 'Squat', notes: 'Slow down', catalogId: null, sets: [{ reps: 5, weight: 100 }, { reps: 8, weight: null }] };
    for (const plan of [newTrainingPlan('Lifting', 'daily', { 0: [squat, exercise('Bench')] }), newTrainingPlan('Volleyball', 'daily', { 0: [exercise('Pogo jump')] })]) {
      await device.repos.trainingPlans.save(plan);
      await device.repos.trainingPlans.setPlanActive(plan.id, true);
    }
    renderApp('/workouts', device);

    await user.click(within(await cardToday('Lifting')).getByRole('link', { name: 'Lifting' }));
    let sheet = await dialog('Lifting');
    expect(sheet).toHaveTextContent('2 exercises · 3 sets');
    expect(sheet).not.toHaveTextContent('Pogo jump');
    expect(sheet).not.toHaveTextContent('Slow down');
    await user.click(within(sheet).getByRole('button', { name: 'Squat 2 × 5–8' }));
    expect(sheet).toHaveTextContent('Slow down');
    await user.click(within(sheet).getByRole('button', { name: /^Bench/ })); // one at a time
    expect(sheet).not.toHaveTextContent('Slow down');
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(within(await cardToday('Lifting')).getByRole('link', { name: 'Lifting' }));
    sheet = await dialog('Lifting');
    await user.click(within(sheet).getByRole('button', { name: "Start today's session of Lifting" }));
    await user.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await within(await cardToday('Lifting')).findByRole('link', { name: 'Continue Lifting' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); // starting replaced the sheet
  });

  it('keeps a long workout short behind dots, and leads from the card to editing the plan', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const names = ['Squat', 'Bench', 'Row', 'Press', 'Curl', 'Plank'];
    const plan = newTrainingPlan('Lifting', 'daily', { 0: names.map(exercise) });
    await device.repos.trainingPlans.save(plan);
    await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/workouts', device);

    const card = await cardToday('Lifting');
    expect(within(card).getByText('Row')).toBeInTheDocument();
    expect(within(card).queryByText('Press')).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Show 3 more exercises' }));
    expect(within(card).getByText('Plank')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Show fewer exercises' }));
    expect(within(card).queryByText('Plank')).not.toBeInTheDocument();
    expect(within(card).queryByRole('link', { name: 'Open day' })).not.toBeInTheDocument();

    await user.click(within(card).getByRole('link', { name: 'Lifting' }));
    await user.click(within(await dialog('Lifting')).getByRole('link', { name: 'Edit Lifting' }));
    expect(await screen.findByRole('button', { name: 'Back' })).toBeInTheDocument();
  });
});

describe('the + while training', () => {
  const addSquat = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(await screen.findByLabelText('Search exercises'), 'squat');
    await user.click((await screen.findAllByRole('button', { name: /squat/i }))[0]!);
    await user.click(within(await dialog('Add exercise')).getByRole('button', { name: 'Add' }));
  };

  it('adds an exercise to the session under way, with no buttons left at the bottom', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.workouts.save(newWorkout(today(), 'Legs'));
    renderApp(`/day/${today()}`, device);

    const card = await screen.findByRole('region', { name: 'Legs' });
    expect(within(card).queryByRole('button', { name: /Add exercise|Send/ })).not.toBeInTheDocument();
    await chooseFromMenu(user, 'Add to this day', 'Add exercise');
    await addSquat(user);
    expect(await within(await screen.findByRole('region', { name: 'Legs' })).findByText(/3 × 10/)).toBeInTheDocument();
  });

  it('starts a workout on an empty day only once an exercise is added', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp(`/day/${today()}`, device);

    await chooseFromMenu(user, 'Add to this day', 'Add exercise');
    await user.click(await screen.findByRole('button', { name: 'Back' })); // changed their mind: nothing is left behind
    expect(await screen.findByText(/Nothing logged on this day/)).toBeInTheDocument();
    expect(await device.store.direct.count('workouts')).toBe(0);

    await chooseFromMenu(user, 'Add to this day', 'Add exercise');
    await addSquat(user);
    expect(await screen.findByRole('region', { name: 'Workout' })).toHaveTextContent(/3 × 10/);
  });
});

/** Spins the minutes and seconds wheels, as a finger would; the seconds go by 5. */
const spinTo = (clock: HTMLElement, minutes: number, seconds: number) => {
  for (const [name, row] of [['Minutes', minutes], ['Seconds', seconds / 5]] as const) {
    const wheel = within(clock).getByRole('spinbutton', { name });
    wheel.scrollTop = row * 40;
    fireEvent.scroll(wheel);
  }
};

describe('resting between sets', () => {
  it('counts down after each set, gathers finished exercises, offers the rest before the next, and keeps rests per exercise', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Legs', 'daily', { 0: [
      { name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }, { reps: 5, weight: 100 }] },
      { name: 'Lunge', notes: '', catalogId: null, sets: [{ reps: 10, weight: null }] },
    ] });
    await device.repos.trainingPlans.save(plan);
    await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/', device);
    await user.click(await screen.findByRole('button', { name: /^Start / }));

    expect(await screen.findByRole('timer', { name: 'Workout time' })).toHaveTextContent(/Workout time0:0\d/);
    await user.click(screen.getByRole('button', { name: 'Stop stopwatch' }));
    await waitFor(() => expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent(/Stopped/));
    await user.click(screen.getByRole('button', { name: 'Reset stopwatch' }));
    await waitFor(() => expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent('Workout time0:00'));
    await user.click(screen.getByRole('button', { name: 'Start stopwatch' }));
    expect(await screen.findByRole('button', { name: 'Stop stopwatch' })).toBeInTheDocument();
    const squatSets = within(await screen.findByRole('group', { name: 'Squat' }));
    await user.click(squatSets.getByRole('button', { name: 'Set 1 not done' }));
    const timer = await screen.findByRole('timer', { name: 'Rest' });
    expect(timer).toHaveTextContent('1:30');
    await user.click(within(timer).getByRole('button', { name: '15 seconds more' }));
    expect(timer).toHaveTextContent('1:45');
    await user.click(within(timer).getByRole('button', { name: 'Skip rest' }));
    expect(screen.queryByRole('timer', { name: 'Rest' })).not.toBeInTheDocument();

    await user.click(squatSets.getByRole('button', { name: 'Set 2 not done' })); // the last set: the exercise is done
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Squat' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Completed exercises/ })).toHaveTextContent('1/2');
    expect(screen.queryByRole('timer', { name: 'Rest' })).not.toBeInTheDocument();

    // the timers on top offer the rest before the next exercise
    expect(screen.getByRole('status')).toHaveTextContent(/Squat done.*Next: Lunge/);
    await user.click(screen.getByRole('button', { name: 'Rest 2m' }));
    expect(screen.getByRole('timer', { name: 'Rest before the next exercise' })).toHaveTextContent('2:00');

    await user.click(within(screen.getByRole('group', { name: 'Lunge' })).getByRole('button', { name: 'Set 1 not done' }));
    expect(await screen.findByText(/Every exercise is done/)).toBeInTheDocument();
    expect(screen.getByRole('timer', { name: 'Workout time' })).toHaveTextContent(/Finished in/);

    await user.click(screen.getByRole('button', { name: /Completed exercises/ }));
    const completed = await dialog('Completed exercises');
    await user.click(within(within(completed).getByRole('region', { name: 'Squat' })).getByRole('button', { name: 'Set 1 done' }));
    await user.keyboard('{Escape}');
    expect(await screen.findByRole('group', { name: 'Squat' })).toBeInTheDocument(); // back in the list

    cleanup();
    renderApp(`/workouts/plan/${plan.id}`, device);
    await user.click(await screen.findByRole('button', { name: /^Squat/ }));
    const edit = await dialog('Edit exercise');
    await user.click(within(edit).getByRole('radio', { name: 'Rest' }));
    spinTo(within(edit).getByRole('group', { name: 'Rest between sets' }), 0, 45);
    spinTo(within(edit).getByRole('group', { name: 'Rest after the exercise' }), 3, 0);
    await user.click(within(edit).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /^Squat/ })).toHaveTextContent('Rest 45s between sets · 3m after'));
  });
});

describe('a sheet', () => {
  it('closes when its top is dragged down, and springs back from a short drag', async () => {
    const user = userEvent.setup();
    renderApp('/workouts');
    await chooseFromMenu(user, 'Workout actions', 'Add a workout');
    const sheet = await dialog('Add a workout');
    const drag = (dy: number) => {
      const grip = sheet.querySelector('.modal-grip')!;
      grip.setPointerCapture = () => {}; // jsdom refuses to capture a pointer that only exists in this test
      const touch = (type: string, y: number) => fireEvent(grip, new MouseEvent(type, { bubbles: true, clientY: y }));
      touch('pointerdown', 100);
      touch('pointermove', 100 + dy);
      touch('pointerup', 100 + dy);
    };
    drag(30);
    expect(sheet).toBeInTheDocument();
    drag(120);
    expect(sheet).not.toBeInTheDocument();
  });
});

describe('swiping a set', () => {
  /** Drags a row sideways, as a finger would, and lets go. */
  const swipe = (row: HTMLElement, dx: number) => {
    const body = row.querySelector('.swipe-body')!;
    body.setPointerCapture = () => {}; // jsdom refuses to capture a pointer that only exists in this test
    // A mouse event under the pointer event's name carries the coordinates.
    const touch = (type: string, x: number) => fireEvent(body, new MouseEvent(type, { bubbles: true, clientX: x, clientY: 100 }));
    touch('pointerdown', 200);
    touch('pointermove', 200 + dx);
    touch('pointerup', 200 + dx);
    return body as HTMLElement;
  };

  it('puts a row that stays on screen back in place once it is done, instead of leaving it slid away', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Push', 'daily', { 0: [
      { name: 'Bench', notes: '', catalogId: null, sets: [{ reps: 6, weight: null }, { reps: 6, weight: null }, { reps: 6, weight: null }] },
    ] });
    await device.repos.trainingPlans.save(plan);
    await device.repos.trainingPlans.setPlanActive(plan.id, true);
    renderApp('/', device);
    await user.click(await screen.findByRole('button', { name: /^Start / }));

    const bench = within(await screen.findByRole('group', { name: 'Bench' }));
    await user.click(bench.getByRole('button', { name: 'Set 1 not done' }));
    await user.click(await bench.findByRole('button', { name: /1 set done/ })); // show the done set again: its row stays mounted

    const row = bench.getByRole('group', { name: 'Set 1 of Bench' });
    const body = swipe(row, 150); // swiped to undo
    await waitFor(() => expect(bench.getByRole('button', { name: 'Set 1 not done' })).toBeInTheDocument());
    await waitFor(() => expect(body.style.transform).toBe('')); // not left off screen with the green "Undo" showing
    expect(row).not.toHaveClass('ready');
  });
});

describe('deleting from the lists', () => {
  it('deletes a diet straight from the Diet list, after a confirmation, and a workout from the list of workouts', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.dietPlans.save(newDietPlan('Cut'));
    await device.repos.dietPlans.save(newDietPlan('Bulk'));
    await device.repos.trainingPlans.save(newTrainingPlan('Legs', 'daily'));
    renderApp('/food', device);
    await user.click(await screen.findByRole('button', { name: 'your diets' }));

    await user.click(await screen.findByRole('button', { name: 'Delete Cut' }));
    const confirm = await dialog('Delete “Cut”?');
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(await device.store.direct.count('diet_plans')).toBe(2); // asked first: cancelling keeps it

    await user.click(await screen.findByRole('button', { name: 'Delete Cut' }));
    await user.click(within(await dialog('Delete “Cut”?')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Cut')).not.toBeInTheDocument());
    expect(screen.getByText('Bulk')).toBeInTheDocument();
    expect(await device.store.direct.count('diet_plans')).toBe(1);

    cleanup();
    renderApp('/workouts', device);
    await user.click(await screen.findByRole('button', { name: 'your workouts' }));
    await user.click(await screen.findByRole('button', { name: 'Delete Legs' }));
    await user.click(within(await dialog('Delete “Legs”?')).getByRole('button', { name: 'Delete' }));
    await waitFor(async () => expect(await device.store.direct.count('training_plans')).toBe(0));
  });
});

describe('widgets', () => {
  it('lets Today be made your own: remove, add and resize widgets, kept for next time', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.profile.setWeight(today(), 80);
    renderApp('/', device);

    const board = await screen.findByRole('region', { name: 'Widgets' });
    expect(within(board).queryByRole('region', { name: 'Weight' })).not.toBeInTheDocument();
    await user.click(within(board).getByRole('button', { name: 'Edit widgets' }));
    await user.click(within(board).getByRole('button', { name: 'Remove Energy' }));
    await user.click(within(board).getByRole('button', { name: 'Add widget' }));
    await user.click(within(await dialog('Add a widget')).getByRole('button', { name: 'Add Weight' }));
    await user.click(within(board).getByRole('button', { name: 'Make Weight small' }));
    await user.click(within(board).getByRole('button', { name: 'Add widget' }));
    await user.click(within(await dialog('Add a widget')).getByRole('button', { name: 'Add Water' }));
    within(board).getByRole('button', { name: 'Move Water' }).focus();
    await user.keyboard('{ArrowUp}'); // what dragging it over Weight does
    await user.click(within(board).getByRole('button', { name: 'Done' }));

    expect(within(board).queryByRole('region', { name: /Energy consumed/ })).not.toBeInTheDocument();
    expect(within(board).getByRole('region', { name: 'Weight' })).toHaveTextContent('80 kg');
    expect(within(board).getByRole('region', { name: 'Water' })).toHaveTextContent('0 L today');
    await waitFor(async () => expect((await device.store.direct.get(Tables.profile, 'me'))?.layout?.today?.slice(-2)).toEqual([{ id: 'water', size: 'half' }, { id: 'weight', size: 'half' }]));
  });

  it('drags a widget by its handle, and saves where it was let go', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/', device);
    const board = await screen.findByRole('region', { name: 'Widgets' });
    await user.click(within(board).getByRole('button', { name: 'Edit widgets' }));

    // jsdom has no layout: say which widget lies under the finger
    const under = (id: string) => { document.elementFromPoint = () => board.querySelector(`[data-widget="${id}"]`); };
    fireEvent.pointerDown(within(board).getByRole('button', { name: 'Move Energy' }));
    under('training');
    fireEvent.pointerMove(document);
    fireEvent.pointerMove(document); // still over it: does not swap back
    fireEvent.pointerUp(document);
    await waitFor(async () => expect((await device.store.direct.get(Tables.profile, 'me'))?.layout?.today?.map((s) => s.id)).toEqual(['training', 'energy', 'progress', 'meals']));
  });

  it('fills the new widgets from what was trained and eaten', async () => {
    const device = makeDevice();
    const chicken = { id: 'crea:1' as const, name: 'Pollo', brand: null, per100g: { kcal: 110, protein: 23, carbs: 0, fat: 1.5 }, servingGrams: null };
    const meals = ['Breakfast', 'Dinner'].map((name) => ({ ...newMeal(name, name === 'Dinner' ? '23:59' : '00:01'), foods: [{ id: name, name: 'Pollo', quantity: '', portion: { food: chicken, grams: 200 } }] }));
    const diet = meals.reduce((p, meal) => putMeal(p, meal, daysOf('weekly')), newDietPlan('Cut'));
    await device.repos.dietPlans.save({ ...packWeek(diet), isActive: true });
    await device.repos.foodLog.saveDay({ date: today(), waterMl: 500, entries: [{ id: 'e', meal: 'Breakfast', portion: { food: chicken, grams: 100 } }] });
    await device.repos.foodLog.saveDay({ date: addDays(today(), -3), entries: [{ id: 'f', meal: 'Lunch', portion: { food: chicken, grams: 1000 } }] });
    const ids = [
      'macros', 'muscles', 'streak', 'meals', 'untrained', 'activity', 'volume', 'month', 'time', 'lastWorkout', 'tomorrow', 'bests',
      'quickAdd', 'eaten', 'calorieWeek', 'averageDay', 'waterWeek', 'composition',
    ];
    const squat = { id: 'x', name: 'Squat', notes: '', catalogId: 'Barbell_Squat', restSeconds: null, restAfterSeconds: null, sets: [{ id: 's', plannedReps: 5, plannedWeight: 100, actualReps: 5, actualWeight: 100, done: true, note: '' }] };
    await device.repos.workouts.save({ id: 'w', date: today(), title: 'Legs', planId: null, elapsedMs: 75 * 60_000, runningSince: null, exercises: [squat] });
    await device.repos.profile.saveProfile({ ...defaultProfile, layout: { today: ids.map((id) => ({ id, size: 'half' as const })) } });
    renderApp('/', device);

    expect(await screen.findByRole('region', { name: 'Macros' })).toHaveTextContent('Protein 23 g');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Muscles this week' })).toHaveTextContent('Most: Quads'));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Streak' })).toHaveTextContent('1week in a row'));
    expect(screen.getByRole('region', { name: 'Next meal' })).toHaveTextContent(/Dinner.*Pollo.*220 kcal/);
    for (const [name, text] of [
      ['Weight lifted', '500 kg'], ['This month', /^This month1workout · 0 last month/], ['Time trained', '1h 15m'], ['Last workout', /LegsToday1 set · 500 kg/],
      ['Tomorrow', 'Rest day'], ['Latest bests', /Squat100 kg × 5/], ['Activity', '1 day in 9 weeks'], ['Left to train', 'No sets in the last 7 days'],
      ['Eaten today', /Pollo110 kcal/], ['Average day', /1100 kcal.*over 1 of the last 7 days/], ['Water this week', /0\.5 L/], ['Add food', 'SearchScanPhoto'],
    ] as const) await waitFor(() => expect(screen.getByRole('region', { name })).toHaveTextContent(text));
    expect(screen.getByRole('region', { name: 'Calories this week' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Body composition' })).toBeInTheDocument();
  });

  it('shows the body on Diet, and every chart in Stats', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    await device.repos.profile.setWeight('2026-10-01', 81, { waterPct: 57 });
    await device.repos.profile.setWeight('2026-10-08', 80, { waterPct: 58 });
    renderApp('/food', device);

    const water = await screen.findByRole('region', { name: 'Water' });
    const glass = within(water).getByRole('button', { name: '+ 250 ml' });
    await waitFor(() => expect(glass).toBeEnabled());
    await user.click(glass);
    await user.click(glass);
    await waitFor(() => expect(water).toHaveTextContent('0.5 L today'));
    await user.click(within(water).getByRole('button', { name: 'Remove 250 ml' }));
    await waitFor(() => expect(water).toHaveTextContent('0.25 L today'));

    const composition = await screen.findByRole('region', { name: 'Body composition' });
    expect(within(composition).getByRole('img', { name: 'Body water: 58% of the body' })).toBeInTheDocument();
    expect(within(composition).getByRole('img', { name: /Body water trend, from 57% to 58%/ })).toBeInTheDocument();
    await user.click(within(composition).getByRole('link', { name: 'Stats' }));

    expect(await screen.findByRole('heading', { name: 'Stats' })).toBeInTheDocument();
    expect(screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'))) // all of them, those with readings first
      .toEqual(['Weight', 'Body water', 'Body fat', 'Lean mass', 'Muscle mass', 'Protein', 'Bone mass', 'Visceral fat']);
    expect(screen.getByRole('img', { name: /Weight trend, from 81 kg to 80 kg/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit widgets' })).not.toBeInTheDocument();
  });
});

describe('sharing a plan as a file', () => {
  // jsdom's File has no text(); browsers do.
  const jsonFile = (content: string, name: string) =>
    Object.assign(new File([content], name, { type: 'application/json' }), { text: async () => content });

  it('imports a .fitos.json file as an inactive copy, and refuses anything else', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const plan = newTrainingPlan('Strength', 'daily', { 0: [{ name: 'Squat', notes: '', catalogId: null, sets: [{ reps: 5, weight: 100 }] }] });
    const device = makeDevice();
    renderApp('/workouts', device);

    const file = jsonFile(envelopeFile('training_plan', { ...plan, isActive: true }), 'strength.fitos.json');
    await user.upload(await screen.findByLabelText('File to import'), file);
    const review = await dialog('Review the plan'); // looked over first: nothing is kept yet
    expect(await device.store.direct.count('training_plans')).toBe(0);
    await user.click(within(review).getByRole('button', { name: 'Import plan' }));
    expect(await screen.findByText(/Imported workout plan “Strength”/)).toBeInTheDocument();
    const saved = await device.store.direct.list(Tables.trainingPlans);
    expect(saved).toHaveLength(1);
    expect(saved[0]!.isActive).toBe(false);
    expect(saved[0]!.id).not.toBe(plan.id);

    await user.upload(screen.getByLabelText('File to import'), jsonFile('{"hello":1}', 'other.json'));
    expect(await screen.findByText("That file can't be imported.")).toBeInTheDocument();
  });

  it('offers to share a plan from its screen', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    const plan = newTrainingPlan('Strength', 'daily');
    await device.repos.trainingPlans.save(plan);
    renderApp(`/workouts/plan/${plan.id}`, device);
    await user.click(await screen.findByRole('button', { name: 'Share' }));
    const sheet = await dialog('Share “Strength”');
    expect(within(sheet).getByRole('button', { name: /Share as file/ })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: /Send with a code/ })).not.toBeInTheDocument(); // no server in this build
  });
});

describe('meals per day', () => {
  it('lets you choose how many meals a day and name them', async () => {
    const user = userEvent.setup();
    const device = makeDevice();
    renderApp('/tracker', device);
    await chooseFromMenu(user, 'Log food', 'Meals per day');
    const form = await dialog('Meals per day');
    await user.click(within(form).getByRole('button', { name: 'One more meal' }));
    expect(within(form).getByLabelText('Meal 2')).toHaveValue('Morning snack'); // untouched names follow the count
    await user.clear(within(form).getByLabelText('Meal 5'));
    await user.type(within(form).getByLabelText('Meal 5'), 'Late dinner');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    await waitFor(async () => expect((await device.store.direct.get(Tables.profile, 'me'))?.mealNames).toHaveLength(5));
    await chooseFromMenu(user, 'Log food', /Search food/); // and food can go to any of them
    expect((await screen.findAllByRole('radio')).map((r) => r.textContent)).toEqual(['Breakfast', 'Morning snack', 'Lunch', 'Afternoon snack', 'Late dinner']);
  });

  it('refuses two meals with the same name', async () => {
    const user = userEvent.setup();
    renderApp('/tracker');
    await chooseFromMenu(user, 'Log food', 'Meals per day');
    const form = await dialog('Meals per day');
    await user.clear(within(form).getByLabelText('Meal 2'));
    await user.type(within(form).getByLabelText('Meal 2'), 'breakfast');
    expect(within(form).getByText('Give every meal its own name.')).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});
