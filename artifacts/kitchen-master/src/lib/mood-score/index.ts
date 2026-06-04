/**
 * NestNutrin Mood Score — public entry point.
 *
 * Main function:
 *   scoreRecipe({ ingredients, servings }) -> { per100g, perServing, ... }
 *
 * Use per100g.score as the value you store and sort/search by.
 */
export { scoreRecipe } from "./moodScore";
export type {
  ScoreRecipeInput,
  ScoreRecipeResult,
  ScoreBlock,
  ResolvedLine,
  RecipeIngredientInput,
} from "./moodScore";
export { resolveIngredient, FOOD_LIST, BY_CODE } from "./resolver";
export type { Food } from "./resolver";
export type { Contributor } from "./scorer";
