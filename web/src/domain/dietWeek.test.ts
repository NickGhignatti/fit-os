import { describe, expect, it } from 'vitest';
import { asWeek, daysOfMeal, mealTitle, mealsOfWeek, mealsOnDay, packWeek, type DietPlan } from './diet';
import { addFood, newDietPlan, newMeal, putMeal, splitMeal, updateFood } from './edit';
import { daysOf } from './plan';

const WEEK = daysOf('weekly');
const names = (plan: DietPlan, day: 1 | 2 | 7) => mealsOnDay(plan, day).map((m) => m.name);

describe('a diet as a week of meals', () => {
  it('puts a meal on the days chosen, in clock order, one of each name a day', () => {
    const dinner = newMeal('Dinner', '20:00');
    const lunch = newMeal('Lunch', '13:00');
    let plan = putMeal(putMeal(newDietPlan('Cut'), dinner, WEEK), lunch, WEEK);
    expect(names(plan, 1)).toEqual(['Lunch', 'Dinner']);

    const pizza = newMeal('dinner', '21:00');
    plan = putMeal(plan, pizza, [7]);
    expect(names(plan, 7)).toEqual(['Lunch', 'dinner']);
    expect(daysOfMeal(plan, dinner.id)).toEqual([1, 2, 3, 4, 5, 6]);

    plan = putMeal(plan, lunch, []);
    expect(mealsOfWeek(plan).map((m) => m.name)).toEqual(['Dinner', 'dinner']);
  });

  it('changes a meal on all its days at once, and one split off on its own', () => {
    const lunch = newMeal('Lunch');
    let plan = addFood(putMeal(newDietPlan('Cut'), lunch, WEEK), lunch.id, 'Rice', '80 g');
    const split = splitMeal(plan, mealsOnDay(plan, 1)[0]!, [7]);
    plan = split.plan;
    const [rice] = mealsOnDay(plan, 1)[0]!.foods;
    plan = updateFood(plan, rice!.id, 'Pasta', '100 g');
    expect(WEEK.map((d) => mealsOnDay(plan, d)[0]!.foods[0]!.name)).toEqual([...Array(6).fill('Pasta'), 'Rice']);
    expect(daysOfMeal(plan, split.meal.id)).toEqual([7]);
  });

  it('sums up a meal in a few words', () => {
    const of = (...foods: string[]) => mealTitle({ ...newMeal('Lunch'), foods: foods.map((name) => ({ id: name, name, quantity: '', portion: null })) });
    expect(of()).toBe('');
    expect(of('Chicken, breast, raw')).toBe('Chicken');
    expect(of('Rice (white)', 'Chicken, breast, raw')).toBe('Rice and Chicken');
    expect(of('Rice', 'Chicken', 'Oil')).toBe('Rice, Chicken and Oil');
    expect(of('Rice', 'Chicken', 'Oil', 'Apple')).toBe('Rice, Chicken and 2 more');
  });

  it('stores a week of equal days once, and reads it back the same', () => {
    const plan = putMeal(newDietPlan('Cut'), newMeal('Lunch'), WEEK);
    const stored = packWeek(plan);
    expect(stored).toMatchObject({ recurrence: 'daily' });
    expect(Object.keys(stored.meals)).toEqual(['0']);
    expect(asWeek(stored)).toEqual(plan);
    expect(packWeek(putMeal(plan, newMeal('Snack'), [3])).recurrence).toBe('weekly');
  });

  it('counts equal meals of an older weekly diet, copied day by day, as one', () => {
    const lunch = () => ({ ...newMeal('Lunch', '13:00'), foods: [{ id: newMeal('').id, name: 'Rice', quantity: '80 g', portion: null }] });
    const old: DietPlan = { ...newDietPlan('Old'), recurrence: 'weekly', meals: { 1: [lunch(), newMeal('Snack'), newMeal('Snack')], 2: [lunch()], 4: [newMeal('Lunch', '13:00')] } };
    const meals = mealsOfWeek(asWeek(old));
    expect(meals.map((m) => [m.name, daysOfMeal(asWeek(old), m.id)])).toEqual([['Lunch', [1, 2]], ['Lunch', [4]], ['Snack', [1]], ['Snack', [1]]]);
  });
});
