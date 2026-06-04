import { Router, type IRouter } from "express";
import { supabaseForUser, supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  calcFamilyTDEE,
  type HouseholdMemberTDEE,
} from "../lib/nutritionCompute";
import {
  buildKitchenHeroes,
  recipeSatisfiesHeroes,
} from "../utils/heroIngredients";
import { isDessertCourse } from "../lib/communityCategories";

const router: IRouter = Router();

// ─── Meal pool — canonical source mirroring MEAL_DB in kitchen-master ───────
// Names MUST match mealDB.ts on the frontend exactly.
// When adding meals to the frontend MEAL_DB, add them here too.

interface MealEntry {
  name: string;
  culture: string;
  course: "Breakfast" | "Lunch" | "Snack" | "Dinner";
  diet: "Veg" | "Vegan" | "Non-Veg";
  kcal: number;
}

const COMPACT_MEALS: MealEntry[] = [
  // South Indian — Breakfast
  { name: "Idli & Sambar", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 200 },
  { name: "Dosa & Chutney", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 250 },
  { name: "Upma", culture: "South Indian", course: "Breakfast", diet: "Vegan", kcal: 180 },
  { name: "Pongal & Vada", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 350 },
  { name: "Pesarattu", culture: "South Indian", course: "Breakfast", diet: "Vegan", kcal: 200 },
  { name: "Rava Idli", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 220 },
  { name: "Oothappam", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 280 },
  { name: "Adai", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 260 },
  { name: "Poori & Potato Masala", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 400 },
  { name: "Sevai", culture: "South Indian", course: "Breakfast", diet: "Vegan", kcal: 200 },
  { name: "Kichadi", culture: "South Indian", course: "Breakfast", diet: "Veg", kcal: 230 },
  { name: "Tomato Upma", culture: "South Indian", course: "Breakfast", diet: "Vegan", kcal: 190 },
  // South Indian — Lunch
  { name: "Rice & Sambar & Rasam", culture: "South Indian", course: "Lunch", diet: "Veg", kcal: 480 },
  { name: "Curd Rice", culture: "South Indian", course: "Lunch", diet: "Veg", kcal: 350 },
  { name: "Lemon Rice", culture: "South Indian", course: "Lunch", diet: "Vegan", kcal: 400 },
  { name: "Tamarind Rice", culture: "South Indian", course: "Lunch", diet: "Vegan", kcal: 420 },
  { name: "Kootu & Rice", culture: "South Indian", course: "Lunch", diet: "Vegan", kcal: 450 },
  { name: "Bisi Bele Bath", culture: "South Indian", course: "Lunch", diet: "Veg", kcal: 520 },
  { name: "Chicken Biryani & Raita", culture: "South Indian", course: "Lunch", diet: "Non-Veg", kcal: 650 },
  { name: "Mutton Kuzhambu & Rice", culture: "South Indian", course: "Lunch", diet: "Non-Veg", kcal: 600 },
  { name: "Tomato Rice", culture: "South Indian", course: "Lunch", diet: "Vegan", kcal: 380 },
  { name: "Variety Rice Meals", culture: "South Indian", course: "Lunch", diet: "Veg", kcal: 500 },
  { name: "More Kuzhambu & Rice", culture: "South Indian", course: "Lunch", diet: "Veg", kcal: 460 },
  { name: "Kaara Kuzhambu & Rice", culture: "South Indian", course: "Lunch", diet: "Vegan", kcal: 480 },
  // South Indian — Dinner
  { name: "Chapathi & Dal", culture: "South Indian", course: "Dinner", diet: "Vegan", kcal: 350 },
  { name: "Idli & Sambar", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 200 },
  { name: "Dosa & Chutney", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 250 },
  { name: "Ven Pongal", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 380 },
  { name: "Roti & Kurma", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 400 },
  { name: "Rice & Rasam", culture: "South Indian", course: "Dinner", diet: "Vegan", kcal: 350 },
  { name: "Adai & Avial", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 420 },
  { name: "Chapathi & Potato Curry", culture: "South Indian", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Poori & Channa", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 500 },
  { name: "Chicken Curry & Roti", culture: "South Indian", course: "Dinner", diet: "Non-Veg", kcal: 550 },
  { name: "Egg Curry & Rice", culture: "South Indian", course: "Dinner", diet: "Non-Veg", kcal: 480 },
  { name: "Paratha & Raita", culture: "South Indian", course: "Dinner", diet: "Veg", kcal: 450 },
  // South Indian — Snack
  { name: "Sundal", culture: "South Indian", course: "Snack", diet: "Vegan", kcal: 165 },
  { name: "Murukku", culture: "South Indian", course: "Snack", diet: "Vegan", kcal: 150 },
  { name: "Banana Bajji", culture: "South Indian", course: "Snack", diet: "Veg", kcal: 200 },
  { name: "Kozhukattai", culture: "South Indian", course: "Snack", diet: "Vegan", kcal: 120 },
  { name: "Masala Chai & Biscuit", culture: "South Indian", course: "Snack", diet: "Veg", kcal: 120 },
  { name: "Boiled Groundnuts", culture: "South Indian", course: "Snack", diet: "Vegan", kcal: 160 },
  // North Indian — Breakfast
  { name: "Paratha & Curd", culture: "North Indian", course: "Breakfast", diet: "Veg", kcal: 400 },
  { name: "Poha", culture: "North Indian", course: "Breakfast", diet: "Vegan", kcal: 200 },
  { name: "Aloo Puri", culture: "North Indian", course: "Breakfast", diet: "Veg", kcal: 450 },
  { name: "Besan Chilla", culture: "North Indian", course: "Breakfast", diet: "Vegan", kcal: 250 },
  { name: "Moong Dal Chilla", culture: "North Indian", course: "Breakfast", diet: "Vegan", kcal: 220 },
  { name: "Stuffed Paratha", culture: "North Indian", course: "Breakfast", diet: "Veg", kcal: 380 },
  { name: "Sabudana Khichdi", culture: "North Indian", course: "Breakfast", diet: "Vegan", kcal: 350 },
  { name: "Rajma Paratha", culture: "North Indian", course: "Breakfast", diet: "Veg", kcal: 420 },
  { name: "Egg Bhurji & Toast", culture: "North Indian", course: "Breakfast", diet: "Non-Veg", kcal: 400 },
  { name: "Keema Paratha", culture: "North Indian", course: "Breakfast", diet: "Non-Veg", kcal: 500 },
  { name: "Upma", culture: "North Indian", course: "Breakfast", diet: "Vegan", kcal: 180 },
  { name: "Chole Bhature", culture: "North Indian", course: "Breakfast", diet: "Veg", kcal: 600 },
  // North Indian — Lunch
  { name: "Dal Tadka & Rice", culture: "North Indian", course: "Lunch", diet: "Vegan", kcal: 480 },
  { name: "Chole & Rice", culture: "North Indian", course: "Lunch", diet: "Vegan", kcal: 520 },
  { name: "Rajma Chawal", culture: "North Indian", course: "Lunch", diet: "Vegan", kcal: 500 },
  { name: "Paneer Butter Masala & Roti", culture: "North Indian", course: "Lunch", diet: "Veg", kcal: 600 },
  { name: "Matar Paneer & Rice", culture: "North Indian", course: "Lunch", diet: "Veg", kcal: 550 },
  { name: "Palak Paneer & Roti", culture: "North Indian", course: "Lunch", diet: "Veg", kcal: 520 },
  { name: "Aloo Gobi & Roti", culture: "North Indian", course: "Lunch", diet: "Vegan", kcal: 400 },
  { name: "Mixed Dal & Rice", culture: "North Indian", course: "Lunch", diet: "Vegan", kcal: 450 },
  { name: "Chicken Curry & Rice", culture: "North Indian", course: "Lunch", diet: "Non-Veg", kcal: 580 },
  { name: "Mutton Biryani", culture: "North Indian", course: "Lunch", diet: "Non-Veg", kcal: 700 },
  { name: "Fish Curry & Rice", culture: "North Indian", course: "Lunch", diet: "Non-Veg", kcal: 520 },
  { name: "Kadhi Chawal", culture: "North Indian", course: "Lunch", diet: "Veg", kcal: 450 },
  // North Indian — Dinner
  { name: "Roti & Dal Makhani", culture: "North Indian", course: "Dinner", diet: "Veg", kcal: 500 },
  { name: "Paratha & Raita", culture: "North Indian", course: "Dinner", diet: "Veg", kcal: 420 },
  { name: "Naan & Shahi Paneer", culture: "North Indian", course: "Dinner", diet: "Veg", kcal: 650 },
  { name: "Roti & Sabzi", culture: "North Indian", course: "Dinner", diet: "Vegan", kcal: 350 },
  { name: "Khichdi & Papad", culture: "North Indian", course: "Dinner", diet: "Vegan", kcal: 400 },
  { name: "Missi Roti & Channa", culture: "North Indian", course: "Dinner", diet: "Vegan", kcal: 420 },
  { name: "Jeera Rice & Kadhi", culture: "North Indian", course: "Dinner", diet: "Veg", kcal: 450 },
  { name: "Roti & Rajma", culture: "North Indian", course: "Dinner", diet: "Vegan", kcal: 460 },
  { name: "Chicken Tikka & Roti", culture: "North Indian", course: "Dinner", diet: "Non-Veg", kcal: 550 },
  { name: "Egg Curry & Rice", culture: "North Indian", course: "Dinner", diet: "Non-Veg", kcal: 480 },
  { name: "Butter Chicken & Naan", culture: "North Indian", course: "Dinner", diet: "Non-Veg", kcal: 700 },
  { name: "Mutton Rogan Josh & Rice", culture: "North Indian", course: "Dinner", diet: "Non-Veg", kcal: 650 },
  // North Indian — Snack
  { name: "Chana Chaat", culture: "North Indian", course: "Snack", diet: "Vegan", kcal: 200 },
  { name: "Makhana", culture: "North Indian", course: "Snack", diet: "Vegan", kcal: 100 },
  { name: "Samosa", culture: "North Indian", course: "Snack", diet: "Veg", kcal: 260 },
  { name: "Aloo Tikki", culture: "North Indian", course: "Snack", diet: "Veg", kcal: 250 },
  { name: "Moong Dal Namkeen", culture: "North Indian", course: "Snack", diet: "Vegan", kcal: 160 },
  { name: "Masala Chai & Biscuit", culture: "North Indian", course: "Snack", diet: "Veg", kcal: 120 },
  // Kerala — Breakfast
  { name: "Appam & Veg Stew", culture: "Kerala", course: "Breakfast", diet: "Veg", kcal: 320 },
  { name: "Puttu & Kadala Curry", culture: "Kerala", course: "Breakfast", diet: "Vegan", kcal: 300 },
  { name: "Idiyappam & Coconut Milk", culture: "Kerala", course: "Breakfast", diet: "Vegan", kcal: 280 },
  { name: "Dosa & Kerala Chutney", culture: "Kerala", course: "Breakfast", diet: "Veg", kcal: 250 },
  { name: "Rice Porridge (Kanji)", culture: "Kerala", course: "Breakfast", diet: "Vegan", kcal: 180 },
  { name: "Parotta & Egg Curry", culture: "Kerala", course: "Breakfast", diet: "Non-Veg", kcal: 550 },
  { name: "Bread Omelette", culture: "Kerala", course: "Breakfast", diet: "Non-Veg", kcal: 380 },
  { name: "Kallappam & Mutton Curry", culture: "Kerala", course: "Breakfast", diet: "Non-Veg", kcal: 600 },
  { name: "Vellayappam & Chicken Curry", culture: "Kerala", course: "Breakfast", diet: "Non-Veg", kcal: 580 },
  { name: "Upma & Banana", culture: "Kerala", course: "Breakfast", diet: "Vegan", kcal: 270 },
  { name: "Sambar Idli", culture: "Kerala", course: "Breakfast", diet: "Veg", kcal: 220 },
  { name: "Puttu & Banana", culture: "Kerala", course: "Breakfast", diet: "Vegan", kcal: 280 },
  // Kerala — Lunch
  { name: "Rice & Fish Curry", culture: "Kerala", course: "Lunch", diet: "Non-Veg", kcal: 520 },
  { name: "Onam Sadya", culture: "Kerala", course: "Lunch", diet: "Veg", kcal: 700 },
  { name: "Rice & Prawn Curry", culture: "Kerala", course: "Lunch", diet: "Non-Veg", kcal: 560 },
  { name: "Rice & Chicken Curry", culture: "Kerala", course: "Lunch", diet: "Non-Veg", kcal: 600 },
  { name: "Karimeen Pollichathu & Rice", culture: "Kerala", course: "Lunch", diet: "Non-Veg", kcal: 580 },
  { name: "Avial & Rice", culture: "Kerala", course: "Lunch", diet: "Veg", kcal: 450 },
  { name: "Erissery & Rice", culture: "Kerala", course: "Lunch", diet: "Vegan", kcal: 420 },
  { name: "Olan & Rice", culture: "Kerala", course: "Lunch", diet: "Vegan", kcal: 380 },
  { name: "Sambar & Rice", culture: "Kerala", course: "Lunch", diet: "Veg", kcal: 440 },
  { name: "Beef Curry & Rice", culture: "Kerala", course: "Lunch", diet: "Non-Veg", kcal: 620 },
  { name: "Theeyal & Rice", culture: "Kerala", course: "Lunch", diet: "Vegan", kcal: 460 },
  { name: "Kalan & Rice", culture: "Kerala", course: "Lunch", diet: "Veg", kcal: 400 },
  // Kerala — Dinner
  { name: "Parotta & Chicken Curry", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 650 },
  { name: "Puttu & Kadala", culture: "Kerala", course: "Dinner", diet: "Vegan", kcal: 400 },
  { name: "Appam & Mutton Stew", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 580 },
  { name: "Idiyappam & Egg Curry", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 480 },
  { name: "Malabar Parotta & Dal", culture: "Kerala", course: "Dinner", diet: "Vegan", kcal: 550 },
  { name: "Fish Fry & Rice", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 540 },
  { name: "Vegetable Curry & Appam", culture: "Kerala", course: "Dinner", diet: "Veg", kcal: 420 },
  { name: "Egg Roast & Appam", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 500 },
  { name: "Prawn Masala & Rice", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 520 },
  { name: "Dal & Rice", culture: "Kerala", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Thenga Choru (Coconut Rice)", culture: "Kerala", course: "Dinner", diet: "Vegan", kcal: 420 },
  { name: "Chicken Biriyani", culture: "Kerala", course: "Dinner", diet: "Non-Veg", kcal: 680 },
  // Kerala — Snack
  { name: "Banana Chips", culture: "Kerala", course: "Snack", diet: "Vegan", kcal: 152 },
  { name: "Unni Appam", culture: "Kerala", course: "Snack", diet: "Vegan", kcal: 140 },
  { name: "Kozhikodan Halwa", culture: "Kerala", course: "Snack", diet: "Veg", kcal: 220 },
  { name: "Jackfruit Chips", culture: "Kerala", course: "Snack", diet: "Vegan", kcal: 130 },
  { name: "Coconut Water & Snack", culture: "Kerala", course: "Snack", diet: "Vegan", kcal: 80 },
  { name: "Ela Appam", culture: "Kerala", course: "Snack", diet: "Vegan", kcal: 160 },
  // Bengali — Breakfast
  { name: "Luchi & Aloo Dum", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 450 },
  { name: "Radhaballabi & Cholar Dal", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 480 },
  { name: "Muri & Tarkari", culture: "Bengali", course: "Breakfast", diet: "Vegan", kcal: 250 },
  { name: "Khichuri & Begun Bhaja", culture: "Bengali", course: "Breakfast", diet: "Vegan", kcal: 380 },
  { name: "Paratha & Egg Bhurji", culture: "Bengali", course: "Breakfast", diet: "Non-Veg", kcal: 480 },
  { name: "Roti & Dal", culture: "Bengali", course: "Breakfast", diet: "Vegan", kcal: 300 },
  { name: "Bread & Butter & Tea", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 280 },
  { name: "Chire Doi (Poha Curd)", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 200 },
  { name: "Sandesh & Tea", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 220 },
  { name: "Egg Roll", culture: "Bengali", course: "Breakfast", diet: "Non-Veg", kcal: 380 },
  { name: "Aloo Paratha", culture: "Bengali", course: "Breakfast", diet: "Veg", kcal: 380 },
  { name: "Upma", culture: "Bengali", course: "Breakfast", diet: "Vegan", kcal: 180 },
  // Bengali — Lunch
  { name: "Macher Jhol & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 520 },
  { name: "Mutton Kosha & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 620 },
  { name: "Chicken Curry & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 580 },
  { name: "Shukto & Rice", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 380 },
  { name: "Cholar Dal & Rice", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 450 },
  { name: "Aloo Posto & Rice", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 420 },
  { name: "Bhapa Ilish & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 560 },
  { name: "Mochar Ghonto & Rice", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 400 },
  { name: "Niramish Thali", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 480 },
  { name: "Doi Maach & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 540 },
  { name: "Posto Bata & Rice", culture: "Bengali", course: "Lunch", diet: "Vegan", kcal: 360 },
  { name: "Prawn Malai Curry & Rice", culture: "Bengali", course: "Lunch", diet: "Non-Veg", kcal: 580 },
  // Bengali — Dinner
  { name: "Luchi & Alur Dom", culture: "Bengali", course: "Dinner", diet: "Veg", kcal: 450 },
  { name: "Khichuri & Papad", culture: "Bengali", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Roti & Mutton Curry", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 550 },
  { name: "Rice & Egg Curry", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 480 },
  { name: "Paratha & Dal", culture: "Bengali", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Biryani", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 700 },
  { name: "Macher Kalia & Rice", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 560 },
  { name: "Aloo Phulkopir Dalna & Rice", culture: "Bengali", course: "Dinner", diet: "Vegan", kcal: 420 },
  { name: "Chicken Rezala & Roti", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 620 },
  { name: "Dhokar Dalna & Rice", culture: "Bengali", course: "Dinner", diet: "Veg", kcal: 460 },
  { name: "Bhetki Paturi & Rice", culture: "Bengali", course: "Dinner", diet: "Non-Veg", kcal: 500 },
  { name: "Dal & Bhaat", culture: "Bengali", course: "Dinner", diet: "Vegan", kcal: 360 },
  // Bengali — Snack
  { name: "Muri", culture: "Bengali", course: "Snack", diet: "Vegan", kcal: 100 },
  { name: "Mishti Doi", culture: "Bengali", course: "Snack", diet: "Veg", kcal: 160 },
  { name: "Jhalmuri", culture: "Bengali", course: "Snack", diet: "Vegan", kcal: 150 },
  { name: "Singara (Samosa)", culture: "Bengali", course: "Snack", diet: "Veg", kcal: 200 },
  { name: "Doi (Curd)", culture: "Bengali", course: "Snack", diet: "Veg", kcal: 90 },
  { name: "Roshogolla", culture: "Bengali", course: "Snack", diet: "Veg", kcal: 120 },
  // Gujarati — Breakfast
  { name: "Thepla & Curd", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 350 },
  { name: "Dhokla", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 180 },
  { name: "Fafda & Jalebi", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 400 },
  { name: "Sev Usal", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 320 },
  { name: "Handvo", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 280 },
  { name: "Muthia", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 240 },
  { name: "Poha", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 200 },
  { name: "Khandvi", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 160 },
  { name: "Rava Dhokla", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 200 },
  { name: "Bajra Rotla & Ghee", culture: "Gujarati", course: "Breakfast", diet: "Veg", kcal: 350 },
  { name: "Surat Locho", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 220 },
  { name: "Gathiya & Chutney", culture: "Gujarati", course: "Breakfast", diet: "Vegan", kcal: 280 },
  // Gujarati — Lunch
  { name: "Gujarati Thali", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 650 },
  { name: "Dal Dhokli", culture: "Gujarati", course: "Lunch", diet: "Vegan", kcal: 480 },
  { name: "Undhiyu & Puri", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 580 },
  { name: "Kadhi Chawal", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 450 },
  { name: "Ringan Bateta Nu Shaak & Roti", culture: "Gujarati", course: "Lunch", diet: "Vegan", kcal: 380 },
  { name: "Daal Baati Churma", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 700 },
  { name: "Patra & Dal", culture: "Gujarati", course: "Lunch", diet: "Vegan", kcal: 400 },
  { name: "Sev Tameta Nu Shaak & Roti", culture: "Gujarati", course: "Lunch", diet: "Vegan", kcal: 350 },
  { name: "Surti Ponk & Rice", culture: "Gujarati", course: "Lunch", diet: "Vegan", kcal: 380 },
  { name: "Papdi Chawal", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 420 },
  { name: "Batata Nu Shaak & Puri", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 500 },
  { name: "Methi Thepla & Chutney", culture: "Gujarati", course: "Lunch", diet: "Veg", kcal: 380 },
  // Gujarati — Dinner
  { name: "Khichdi & Kadhi", culture: "Gujarati", course: "Dinner", diet: "Veg", kcal: 420 },
  { name: "Thepla & Murabba", culture: "Gujarati", course: "Dinner", diet: "Veg", kcal: 380 },
  { name: "Rotla & Dal", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 350 },
  { name: "Gujarati Khichdi & Papad", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 400 },
  { name: "Puri & Shrikhand", culture: "Gujarati", course: "Dinner", diet: "Veg", kcal: 520 },
  { name: "Bajri Rotla & Raita", culture: "Gujarati", course: "Dinner", diet: "Veg", kcal: 370 },
  { name: "Bhakri & Shaak", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Aamras & Puri", culture: "Gujarati", course: "Dinner", diet: "Veg", kcal: 460 },
  { name: "Toor Dal & Rice", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 380 },
  { name: "Vagharela Chawal", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 350 },
  { name: "Ringan No Olo & Roti", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 360 },
  { name: "Dal Tadka & Rice", culture: "Gujarati", course: "Dinner", diet: "Vegan", kcal: 380 },
  // Gujarati — Snack
  { name: "Dhokla", culture: "Gujarati", course: "Snack", diet: "Vegan", kcal: 80 },
  { name: "Khakhra", culture: "Gujarati", course: "Snack", diet: "Vegan", kcal: 130 },
  { name: "Chikki", culture: "Gujarati", course: "Snack", diet: "Vegan", kcal: 170 },
  { name: "Chakli", culture: "Gujarati", course: "Snack", diet: "Vegan", kcal: 200 },
  { name: "Ganthia", culture: "Gujarati", course: "Snack", diet: "Vegan", kcal: 150 },
  { name: "Mohanthal", culture: "Gujarati", course: "Snack", diet: "Veg", kcal: 240 },
];

// ─── Slot targets as fraction of daily TDEE ──────────────────────────────────
const SLOT_FRACTION: Record<"Breakfast" | "Lunch" | "Snack" | "Dinner", number> = {
  Breakfast: 0.20,
  Lunch: 0.35,
  Snack: 0.10,
  Dinner: 0.35,
};

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Egg dishes that Eggetarian users may eat (they're tagged Non-Veg in the pool
// because the COMPACT_MEALS diet field is Veg/Vegan/Non-Veg — no Eggetarian tag).
const EGG_DISHES = new Set([
  "Egg Curry & Rice", "Parotta & Egg Curry", "Egg Bhurji & Toast",
  "Egg Roll", "Idiyappam & Egg Curry", "Egg Roast & Appam",
  "Rice & Egg Curry", "Paratha & Egg Bhurji", "Bread Omelette",
]);

function dietMatches(mealName: string, mealDiet: string, requestedDiet: string): boolean {
  if (requestedDiet === "Non-Veg") return true;
  if (requestedDiet === "Vegan") return mealDiet === "Vegan";
  if (requestedDiet === "Eggetarian") {
    // Include Veg + Vegan + egg-only Non-Veg dishes; exclude all meat/fish
    if (mealDiet === "Non-Veg" && !EGG_DISHES.has(mealName)) return false;
    return true;
  }
  return mealDiet !== "Non-Veg"; // Veg: exclude all Non-Veg
}

function cultureMatches(mealCulture: string, requestedCulture: string): boolean {
  if (requestedCulture === "Pan-Indian") return true;
  return mealCulture === requestedCulture;
}

interface DayPlan {
  plan_date: string;
  breakfast: string;
  lunch: string;
  snack: string;
  dinner: string;
}

function buildWeekPlan(
  diet: string,
  culture: string,
  familyTdee: number,
  householdSize: number,
  savedMeals: { name: string; course: string; kcal: number }[],
  prioritizeSaved: boolean = true,
  days: number = 7,
  kitchenHeroes: Set<string> | null = null,
): DayPlan[] {
  const slots: ("Breakfast" | "Lunch" | "Snack" | "Dinner")[] = [
    "Breakfast", "Lunch", "Snack", "Dinner",
  ];

  const usedPerSlot: Record<string, Set<string>> = {
    Breakfast: new Set(), Lunch: new Set(), Snack: new Set(), Dinner: new Set(),
  };

  const perPersonTdee = familyTdee / Math.max(1, householdSize);
  // If we know what's in the kitchen, drop any meal whose name calls for a
  // hero protein (chicken/mutton/fish/prawn/paneer/…) the user doesn't have.
  // savedMeals are also filtered so saved chicken recipes can't sneak past.
  const heroOK = (name: string): boolean =>
    !kitchenHeroes || recipeSatisfiesHeroes(name, [], kitchenHeroes);
  const baseBySlot: Record<string, MealEntry[]> = {};
  for (const slot of slots) {
    baseBySlot[slot] = COMPACT_MEALS.filter(
      (m) =>
        m.course === slot &&
        dietMatches(m.name, m.diet, diet) &&
        cultureMatches(m.culture, culture) &&
        heroOK(m.name),
    );
  }
  const filteredSaved = kitchenHeroes
    ? savedMeals.filter((s) => heroOK(s.name))
    : savedMeals;

  const poolBySlot: Record<string, MealEntry[]> = {};
  const savedBySlot: Record<string, typeof savedMeals> = {
    Breakfast: [], Lunch: [], Snack: [], Dinner: [],
  };

  for (const slot of slots) {
    if (prioritizeSaved) {
      poolBySlot[slot] = shuffle(baseBySlot[slot]);
      savedBySlot[slot] = shuffle(filteredSaved.filter((s) => s.course === slot));
    } else {
      const savedAsEntries: MealEntry[] = filteredSaved
        .filter((s) => s.course === slot)
        .map((s) => ({
          name: s.name,
          culture,
          course: slot as MealEntry["course"],
          diet: "Veg" as MealEntry["diet"], // diet already filtered upstream
          kcal: s.kcal,
        }));
      poolBySlot[slot] = shuffle([...baseBySlot[slot], ...savedAsEntries]);
    }
  }

  const today = new Date();
  const plans: DayPlan[] = [];

  for (let d = 0; d < days; d++) {
    const date = new Date(today);
    date.setDate(today.getDate() + d);
    const dateStr = date.toISOString().split("T")[0];
    const dayPlan: Partial<DayPlan> = { plan_date: dateStr };

    for (const slot of slots) {
      const target = perPersonTdee * SLOT_FRACTION[slot];
      let chosen: string | null = null;

      if (prioritizeSaved) {
        const savedCandidates = savedBySlot[slot].filter(
          (s) => !usedPerSlot[slot].has(s.name),
        );
        if (savedCandidates.length > 0) {
          const best = savedCandidates.reduce((prev, cur) =>
            Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target) ? cur : prev,
          );
          chosen = best.name;
        }
      }

      if (!chosen) {
        const pool = poolBySlot[slot].filter((m) => !usedPerSlot[slot].has(m.name));
        if (pool.length > 0) {
          const candidates = pool.slice(0, 4);
          const best = candidates.reduce((prev, cur) =>
            Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target) ? cur : prev,
          );
          chosen = best.name;
        } else {
          const fallback = shuffle(poolBySlot[slot]);
          chosen = fallback[0]?.name ?? null;
        }
      }

      if (chosen) {
        usedPerSlot[slot].add(chosen);
        (dayPlan as Record<string, string>)[slot.toLowerCase()] = chosen;
      }
    }

    plans.push(dayPlan as DayPlan);
  }

  return plans;
}

// ─── Route ───────────────────────────────────────────────────────────────────

/**
 * POST /api/meal-plans/generate
 * Auto-generate a 7-day meal plan based on family TDEE.
 */
router.post(
  "/meal-plans/generate",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const {
      diet = "Veg",
      culture = "South Indian",
      prefer_saved = true,
      days: daysRaw,
    } = req.body as { diet?: string; culture?: string; prefer_saved?: boolean; days?: number };

    const daysNum = Number(daysRaw);
    const days = Number.isFinite(daysNum)
      ? Math.min(7, Math.max(1, Math.round(daysNum)))
      : 7;

    const db = supabaseForUser(req.accessToken!);

    const { data: members } = await db
      .from("household_members")
      .select("age,gender,weight_kg,height_cm,health_goal,health_conditions");

    const familyTdee = calcFamilyTDEE((members ?? []) as HouseholdMemberTDEE[]);
    const householdSize = (members ?? []).length || 1;

    // Fetch saved + community recipes. prefer_saved controls priority, not inclusion.
    let savedMeals: { name: string; course: string; kcal: number }[] = [];
    const COURSE_MAP: Record<string, string> = {
      Breakfast: "Breakfast", "Indian Breakfast": "Breakfast",
      "South Indian Breakfast": "Breakfast", "North Indian Breakfast": "Breakfast",
      Lunch: "Lunch", "Main Course": "Lunch",
      Dinner: "Dinner", Snack: "Snack",
      Appetizer: "Snack", "Side Dish": "Snack",
    };

    try {
      const { data: savedIds } = await db
        .from("saved_recipes")
        .select("recipe_id");
      const ids = (savedIds ?? []).map((r: { recipe_id: string }) => r.recipe_id);
      if (ids.length > 0) {
        const { data: recipes } = await supabaseAdmin
          .from("recipes")
          .select("name,course,nutrition,diet_types")
          .in("id", ids)
          .eq("is_active", true);
        const matched = (recipes ?? [])
          .filter((r) => {
            // Desserts are never auto-planned as a main meal.
            if (isDessertCourse(r.course as string)) return false;
            const mappedCourse = COURSE_MAP[r.course ?? ""];
            if (!mappedCourse) return false;
            const dts = (r.diet_types as string[]) ?? [];
            if (diet === "Vegan" && !dts.includes("Vegan")) return false;
            if ((diet === "Veg" || diet === "Eggetarian") && dts.includes("Non-Veg")) return false;
            return true;
          })
          .map((r) => ({
            name: r.name as string,
            course: COURSE_MAP[r.course ?? ""] ?? "Lunch",
            kcal: ((r.nutrition as { cal?: number }) ?? {}).cal ?? 400,
          }));
        savedMeals = [...savedMeals, ...matched];
      }
    } catch {
      // Non-fatal — skip saved recipes
    }

    try {
      const { data: communityRecipes, error } = await supabaseAdmin
        .from("community_recipes")
        .select("title,course,diet,avg_rating")
        .eq("is_public", true)
        .limit(50);
      if (!error && communityRecipes) {
        const COURSE_FALLBACK_KCAL: Record<string, number> = {
          Breakfast: 250, Lunch: 480, Snack: 150, Dinner: 380,
          "Indian Breakfast": 250, "South Indian Breakfast": 250, "Main Course": 480,
        };
        for (const cr of communityRecipes) {
          // Desserts (course "Dessert", "Cakes & Bakes", etc.) must never be
          // planned into Breakfast/Lunch/Dinner/Snack. Without this guard an
          // unrecognized course silently falls back to "Lunch" below, which is
          // how dessert recipes ended up served as a main lunch dish.
          if (isDessertCourse(cr.course as string)) continue;
          const course = COURSE_FALLBACK_KCAL[(cr.course as string) ?? "Lunch"] !== undefined
            ? (cr.course as string)
            : "Lunch";
          const crDiet = (cr.diet as string) ?? "Veg";
          if (diet === "Vegan" && crDiet !== "Vegan") continue;
          if ((diet === "Veg" || diet === "Eggetarian") && crDiet === "Non-Veg") continue;
          savedMeals.push({
            name: cr.title as string,
            course: (["Breakfast", "Lunch", "Snack", "Dinner"].includes(course)) ? course : "Lunch",
            kcal: COURSE_FALLBACK_KCAL[course] ?? 400,
          });
        }
      }
    } catch {
      // Community table not migrated yet — skip silently
    }

    // Load current kitchen inventory and derive the set of hero proteins
    // that are actually on hand. Used to drop "Chicken Curry & Roti" and
    // similar from the suggestion pool when the user has no chicken etc.
    // Non-fatal: if the table query fails (rare) we just skip the gate.
    let kitchenHeroes: Set<string> | null = null;
    try {
      const { data: invRows } = await db
        .from("kitchen_items")
        .select("name, category");
      if (invRows) kitchenHeroes = buildKitchenHeroes(invRows);
    } catch {
      kitchenHeroes = null;
    }

    const plans = buildWeekPlan(
      diet,
      culture,
      familyTdee,
      householdSize,
      savedMeals,
      prefer_saved,
      days,
      kitchenHeroes,
    );

    // Only send kcal for novel meals not already in COMPACT_MEALS.
    // Frontend uses MEAL_DB (mirrors COMPACT_MEALS) for standard meals,
    // so overriding those values risks propagating bad DB data into the UI.
    const compactNames = new Set(COMPACT_MEALS.map((m) => m.name));
    const mealKcalMap: Record<string, number> = {};
    for (const sm of savedMeals) {
      if (!compactNames.has(sm.name)) mealKcalMap[sm.name] = sm.kcal;
    }

    res.json({
      plans,
      family_tdee: familyTdee,
      household_size: householdSize,
      member_count: (members ?? []).length,
      meal_kcal_map: mealKcalMap,
    });
  },
);

export default router;
