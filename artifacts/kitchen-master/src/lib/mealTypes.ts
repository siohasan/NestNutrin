// Meal-type / course options used when categorizing a recipe. Shared between
// the "My Recipe" import save flow and the imported-recipe editor so the same
// set of categories is offered everywhere. Recipes can belong to MULTIPLE meal
// types (e.g. idli sambar = Breakfast AND Dinner), so selection is multi-select.
export const MEAL_TYPE_OPTIONS = [
  'Breakfast',
  'Indian Breakfast',
  'South Indian Breakfast',
  'Lunch',
  'Main Course',
  'Dinner',
  'Snack',
  'Dessert',
  'Side Dish',
] as const;

export type MealType = (typeof MEAL_TYPE_OPTIONS)[number];
