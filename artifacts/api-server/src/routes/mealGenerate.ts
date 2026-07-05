import { Router, type IRouter } from "express";
import { supabaseForUser, supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import {
  calcFamilyTDEE,
  calculateMemberTDEE,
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
  meal_goal?: string;
}

const COMPACT_MEALS: MealEntry[] = [
  // ── Toddler Tiffins ──
  {
    name: "Veg paratha + curd + apple slices",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 350,
  },
  {
    name: "Mini idli + carrot-coconut chutney + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 285,
  },
  {
    name: "Curd rice + cucumber sticks + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 240,
  },
  {
    name: "Veg pulao + raita + orange",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 346,
  },
  {
    name: "Paneer roll + cherry tomato + pear",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 446,
  },
  {
    name: "Moong dal cheela + mint chutney + watermelon",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 288,
  },
  {
    name: "Cheese-veg sandwich + corn + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Lemon rice + boiled egg + cucumber",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 360,
  },
  {
    name: "Veg upma + curd + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 300,
  },
  {
    name: "Folded dosa + potato masala + papaya",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 323,
  },
  {
    name: "Aloo paratha + curd + pomegranate",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 430,
  },
  {
    name: "Mild rajma-rice + carrot sticks + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 357,
  },
  {
    name: "Veg vermicelli upma + curd + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 276,
  },
  {
    name: "Methi thepla + curd + chikoo",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 380,
  },
  {
    name: "Besan chilla rolls + cucumber + orange",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 306,
  },
  {
    name: "Veg poha (nut-free) + curd + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 285,
  },
  {
    name: "Veg cutlet + curd dip + mango",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 272,
  },
  {
    name: "Dhokla + green chutney + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 256,
  },
  {
    name: "Mini uttapam + tomato chutney + pear",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 297,
  },
  {
    name: "Chapati roll + paneer bhurji + carrot + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Tomato rice + boiled egg + cucumber",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 350,
  },
  {
    name: "Sweet corn-paneer sandwich + watermelon",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 399,
  },
  {
    name: "Ragi dosa + chutney + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 285,
  },
  {
    name: "Mild sambar rice + beetroot poriyal + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 336,
  },
  {
    name: "Veg fried rice + curd + orange",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 340,
  },
  {
    name: "Oats idli + chutney + papaya",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 228,
  },
  {
    name: "Stuffed veg paratha + curd + chikoo",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Egg bhurji + mini chapati + cucumber + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 380,
  },
  {
    name: "Mild veg pasta + cherry tomato + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 352,
  },
  {
    name: "Curd rice + sweet potato cubes + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 270,
  },
  {
    name: "Veg frankie wrap + carrot sticks + pear",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Sabudana khichdi (nut-free) + curd + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 342,
  },
  {
    name: "Pesarattu + chutney + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 270,
  },
  {
    name: "Veg millet noodles + cucumber + orange",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 323,
  },
  {
    name: "Paneer pulao + raita + pomegranate",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 452,
  },
  {
    name: "Steamed veg muthia + curd + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 306,
  },
  {
    name: "Idli upma + chutney + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 266,
  },
  {
    name: "Roti + thick dal + carrot + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 346,
  },
  {
    name: "Veg quesadilla + tomato + pear",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 423,
  },
  {
    name: "Spinach-corn sandwich + cucumber + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 342,
  },
  {
    name: "Cheese veg toast + carrot sticks + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 382,
  },
  {
    name: "Rava idli + chutney + papaya",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 256,
  },
  {
    name: "Veg masala dosa + chutney + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Moong dal khichdi + curd + cucumber + banana",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 336,
  },
  {
    name: "Baked paneer tikka cubes + mini roti + cucumber + grapes",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 480,
  },
  {
    name: "Sprouts dosa + chutney + orange",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 270,
  },
  {
    name: "Banana-oat pancake + curd + berries",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 297,
  },
  {
    name: "Besan veg cheela 'pizza' + cucumber + apple",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 315,
  },
  {
    name: "Veg paratha pinwheels + curd + pear",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 400,
  },
  {
    name: "Cucumber-mint rice + boiled egg + watermelon",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 350,
  },
  // ── Breakfast (Adult) ──
  {
    name: "Idli + sambar + coconut chutney + filter coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 405,
  },
  {
    name: "Ghee podi idli + kara chutney + filter coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 478,
  },
  {
    name: "Kambu (pearl millet) dosai + coconut chutney + buttermilk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Kuzhi paniyaram + coconut chutney + filter coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 476,
  },
  {
    name: "Sodhi (coconut-milk stew) + idiyappam + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 480,
  },
  {
    name: "Inji (ginger) dosai + coconut chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 462,
  },
  {
    name: "Ven pongal + sambar + chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 558,
  },
  {
    name: "Rava kichadi + coconut chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 464,
  },
  {
    name: "Masala dosa + sambar + chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 542,
  },
  {
    name: "Set dosa + veg saagu + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 510,
  },
  {
    name: "Neer dosa + veg kurma + chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 480,
  },
  {
    name: "Bisi bele bath + boondi + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 574,
  },
  {
    name: "Jowar roti + brinjal ennegai + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 540,
  },
  {
    name: "Appam + veg stew + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 495,
  },
  {
    name: "Puttu + kadala curry + banana + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 592,
  },
  {
    name: "Idiyappam + veg kurma + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 495,
  },
  {
    name: "Kappa (tapioca) + kadala curry + black tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 576,
  },
  {
    name: "MLA pesarattu (with upma) + ginger chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 574,
  },
  {
    name: "Telangana sarva pindi + chutney + Irani chai",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 580,
  },
  {
    name: "Garelu (medu vada) + sambar + chutney + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 600,
  },
  {
    name: "Kanda-batata poha + sev + masala chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Sabudana khichdi + curd + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 546,
  },
  {
    name: "Misal pav + buttermilk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Thalipeeth + curd + white butter + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 580,
  },
  {
    name: "Poha-jalebi + masala chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 536,
  },
  {
    name: "Khaman dhokla + green chutney + masala chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 486,
  },
  {
    name: "Thepla + chunda + curd + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Fafda-jalebi + papaya sambharo + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 644,
  },
  {
    name: "Handvo + green chutney + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 518,
  },
  {
    name: "Goan sannas + veg ros + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 525,
  },
  {
    name: "Aloo paratha + white butter + curd + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 742,
  },
  {
    name: "Amritsari kulcha + chole + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 799,
  },
  {
    name: "Chole bhature + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 867,
  },
  {
    name: "Paneer paratha + curd + pickle + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 752,
  },
  {
    name: "Bedmi puri + aloo sabzi + jalebi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 825,
  },
  {
    name: "Pyaaz kachori + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 688,
  },
  {
    name: "Mirchi vada + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 675,
  },
  {
    name: "Litti chokha + chai",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 672,
  },
  {
    name: "Sattu paratha + curd + chai",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 698,
  },
  {
    name: "Ghugni + chura (poha) + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 558,
  },
  {
    name: "Dhuska + ghugni + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 600,
  },
  {
    name: "Luchi + aloo dum + cholar dal",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 776,
  },
  {
    name: "Radhaballavi + aloo dum + chai",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 752,
  },
  {
    name: "Doi-chira (curd-poha) + banana + jaggery",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 495,
  },
  {
    name: "Chakuli pitha + ghuguni + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 574,
  },
  {
    name: "Chila (rice-lentil pancake) + chutney + tea",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 493,
  },
  {
    name: "Jolpan + curd + jaggery + red tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 478,
  },
  {
    name: "Sel roti + aloo dum + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 630,
  },
  {
    name: "Girda + noon chai (pink salt tea)",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 609,
  },
  {
    name: "Aloo ke gutke + poori + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 752,
  },
  {
    name: "Egg dosa + kara chutney + filter coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 585,
  },
  {
    name: "Kari dosa (minced mutton) + onion raita + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 713,
  },
  {
    name: "Aattukaal paya + idiyappam + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 660,
  },
  {
    name: "Chettinad egg masala + idiyappam + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 656,
  },
  {
    name: "Muttai kalakki + dosai + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 630,
  },
  {
    name: "Mutton sodhi + idiyappam + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 710,
  },
  {
    name: "Fish curry + appam + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 644,
  },
  {
    name: "Egg kothu parotta + salna + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 825,
  },
  {
    name: "Nethili (anchovy) fry + idli + chutney",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 651,
  },
  {
    name: "Pathiri + chicken curry + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 693,
  },
  {
    name: "Appam + egg roast + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 640,
  },
  {
    name: "Puttu + beef ularthiyathu + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 759,
  },
  {
    name: "Idiyappam + egg curry + tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 624,
  },
  {
    name: "Kappa + meen (fish) curry + black tea",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 644,
  },
  {
    name: "Neer dosa + chicken ghee roast + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 720,
  },
  {
    name: "Kori rotti (chicken) + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 720,
  },
  {
    name: "Pandi curry (pork) + akki roti + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 825,
  },
  {
    name: "Egg dosa + Andhra karam podi + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 600,
  },
  {
    name: "Nihari + khameeri roti + Irani chai",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 833,
  },
  {
    name: "Paya (trotters) + sheermal + Irani chai",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 782,
  },
  {
    name: "Keema + roti + chai",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 752,
  },
  {
    name: "Egg pulusu + sarva pindi + chai",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 651,
  },
  {
    name: "Kheema pav + cutting chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 784,
  },
  {
    name: "Anda bhurji pav + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 645,
  },
  {
    name: "Malvani egg rassa + vade + tea",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 704,
  },
  {
    name: "Tambda rassa + mutton + bhakri + tea",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 799,
  },
  {
    name: "Chorizo pao + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 768,
  },
  {
    name: "Beef croquettes + pao + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Goan egg bhurji + poee + chai",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 645,
  },
  {
    name: "Egg-stuffed paratha + curd + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 792,
  },
  {
    name: "Keema paratha + curd + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 867,
  },
  {
    name: "Old Delhi nihari + khameeri roti + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 833,
  },
  {
    name: "Kheema kaleji + sheermal + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 808,
  },
  {
    name: "Lucknowi nihari-kulcha + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 833,
  },
  {
    name: "Awadhi egg keema + sheermal + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 720,
  },
  {
    name: "Rampuri egg korma + paratha + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 776,
  },
  {
    name: "Egg masala + pyaaz kachori + chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 750,
  },
  {
    name: "Egg ghugni + chura + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 604,
  },
  {
    name: "Egg curry + dhuska + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 651,
  },
  {
    name: "Kolkata egg roll + chai",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 725,
  },
  {
    name: "Dimer devil + toast + cha",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 696,
  },
  {
    name: "Fish kabiraji cutlet + toast + cha",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 705,
  },
  {
    name: "Egg ghuguni + chakuli pitha + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 620,
  },
  {
    name: "Masor tenga + rice + red tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Jadoh (rice + pork) + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 808,
  },
  {
    name: "Smoked pork + sticky rice + black tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 808,
  },
  {
    name: "Ngari fish curry + rice + black tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 627,
  },
  {
    name: "Pork/chicken momos + thukpa + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 693,
  },
  {
    name: "Berma (fish) + rice + tea",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Harissa (mutton) + girda + noon chai",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 825,
  },
  // ── Lunch (Adult) ──
  {
    name: "South Indian veg meals (sappadu)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 768,
  },
  {
    name: "Madurai veg meals + kara kuzhambu",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 776,
  },
  {
    name: "Chettinad veg meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 816,
  },
  {
    name: "Arisi paruppu sadam + ennai kathirikai",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 805,
  },
  {
    name: "Sambar sadam + potato roast + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 799,
  },
  {
    name: "Coconut veg kuzhambu meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 799,
  },
  {
    name: "Curd rice + vatha kuzhambu meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 736,
  },
  {
    name: "Ragi kali + keerai kuzhambu + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 748,
  },
  {
    name: "Udupi veg meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Jolada rotti oota",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 846,
  },
  {
    name: "Bisi bele bath meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 851,
  },
  {
    name: "Coastal Mangalore veg meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Kerala veg sadya-lite",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 875,
  },
  {
    name: "Kerala veg meals (matta rice)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 816,
  },
  {
    name: "Malabar veg biryani + raita",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 920,
  },
  {
    name: "Andhra veg meals (spicy)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 840,
  },
  {
    name: "Ragi mudda + pappu charu + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 765,
  },
  {
    name: "Telangana veg meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 822,
  },
  {
    name: "Maharashtrian veg thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 882,
  },
  {
    name: "Konkani varan bhaat + sol kadhi",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Vidarbha pithla bhakri",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 851,
  },
  {
    name: "Gujarati thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1000,
  },
  {
    name: "Bajra rotla + ringan olo + chaas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 874,
  },
  {
    name: "Rajasthani dal-baati-churma thali",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1300,
  },
  {
    name: "Gatte ki sabzi + bajra roti + chaas",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 987,
  },
  {
    name: "Dal bafla + bhutte ki kees + chaas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1152,
  },
  {
    name: "Goan veg thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 816,
  },
  {
    name: "Punjabi veg thali",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1170,
  },
  {
    name: "Rajma chawal + salad + lassi",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 925,
  },
  {
    name: "Chole chawal + raita + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 975,
  },
  {
    name: "Bajra khichdi + kadhi + curd",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 960,
  },
  {
    name: "Awadhi veg thali",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 950,
  },
  {
    name: "Kadhi chawal + aloo sabzi + roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 907,
  },
  {
    name: "Garhwali bhatt + mandua roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 916,
  },
  {
    name: "Himachali dham (madra)",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 980,
  },
  {
    name: "Kashmiri veg: nadru yakhni",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 956,
  },
  {
    name: "Bengali veg thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 882,
  },
  {
    name: "Khichuri + labra + beguni",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 907,
  },
  {
    name: "Bihari veg thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 882,
  },
  {
    name: "Jharkhand rice-dal-saag",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 816,
  },
  {
    name: "Odia dalma meals",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 858,
  },
  {
    name: "Pakhala bhata thali (summer)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 750,
  },
  {
    name: "Chhattisgarhi veg thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 816,
  },
  {
    name: "Assamese veg thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Khasi veg meal (tungrymbai-veg)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 822,
  },
  {
    name: "Chakhao + eromba + kangshoi",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 799,
  },
  {
    name: "Dal-bhat-tarkari + gundruk",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 858,
  },
  {
    name: "Naga veg meal (bamboo shoot)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 776,
  },
  {
    name: "Tripura veg godak meal",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 776,
  },
  {
    name: "Mizo bai veg meal",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 799,
  },
  {
    name: "Chennai non-veg meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1000,
  },
  {
    name: "Madurai mutton kuzhambu meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1125,
  },
  {
    name: "Chettinad chicken meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1075,
  },
  {
    name: "Kongunadu kozhi + paruppu sadam",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1029,
  },
  {
    name: "Tirunelveli mutton curry + parotta",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1198,
  },
  {
    name: "Kanyakumari fish curry meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 975,
  },
  {
    name: "Prawn thokku + rice + rasam",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 931,
  },
  {
    name: "Seer fish (vanjaram) fry meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1000,
  },
  {
    name: "Kerala fish meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 975,
  },
  {
    name: "Malabar chicken biryani",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1054,
  },
  {
    name: "Kottayam beef ularthiyathu meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1175,
  },
  {
    name: "Mangalorean fish meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 975,
  },
  {
    name: "Coorg pandi (pork) curry meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1275,
  },
  {
    name: "Donne chicken biryani",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1078,
  },
  {
    name: "Andhra chicken meals (spicy)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1050,
  },
  {
    name: "Hyderabadi chicken biryani",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1100,
  },
  {
    name: "Natu kodi pulusu meals",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1005,
  },
  {
    name: "Kolhapuri mutton thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1222,
  },
  {
    name: "Malvani fish thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1046,
  },
  {
    name: "Mumbai ghar-style mutton curry",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1148,
  },
  {
    name: "Goan fish curry thali",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 975,
  },
  {
    name: "Goan prawn xacuti + rice",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1005,
  },
  {
    name: "Goan pork vindaloo + rice",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1225,
  },
  {
    name: "Rajasthani laal maas + bajra roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1250,
  },
  {
    name: "Safed maas + rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1250,
  },
  {
    name: "Bhopali gosht korma",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1224,
  },
  {
    name: "Butter chicken + naan thali",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1300,
  },
  {
    name: "Tandoori chicken + dal + roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1144,
  },
  {
    name: "Mughlai mutton korma + sheermal",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1224,
  },
  {
    name: "Awadhi mutton biryani",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1125,
  },
  {
    name: "Galouti kebab + sheermal",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1200,
  },
  {
    name: "Kashmiri rogan josh + rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1222,
  },
  {
    name: "Gushtaba + rice (Wazwan)",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1224,
  },
  {
    name: "Pahari chha gosht",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1173,
  },
  {
    name: "Bengali fish thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Kosha mangsho + rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1224,
  },
  {
    name: "Chingri malai curry + rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1050,
  },
  {
    name: "Champaran mutton (ahuna) + rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1198,
  },
  {
    name: "Tribal country-chicken curry meals",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1025,
  },
  {
    name: "Odia fish thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Odia mutton kassa + rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1198,
  },
  {
    name: "Assamese non-veg thali",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 994,
  },
  {
    name: "Assam duck + komora meals",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1198,
  },
  {
    name: "Khasi jadoh + doh-neiiong",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1224,
  },
  {
    name: "Naga smoked pork + sticky rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1250,
  },
  {
    name: "Manipuri fish eromba + chakhao",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 925,
  },
  {
    name: "Sikkimese pork curry + dal bhat",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1198,
  },
  {
    name: "Tripuri mui borok (berma) meals",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 925,
  },
  {
    name: "Mizo bai + smoked pork",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1125,
  },
  {
    name: "Arunachali smoked meat + bamboo shoot",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1175,
  },
  // ── Dinner (Adult) ──
  {
    name: "Chapati + veg kurma + rasam + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 756,
  },
  {
    name: "Parotta + veg salna + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 924,
  },
  {
    name: "Adai-avial + buttermilk",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 819,
  },
  {
    name: "Ragi kali + kara kuzhambu + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 735,
  },
  {
    name: "Idiyappam + veg kurma + tea (Dinner)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 693,
  },
  {
    name: "Appam + veg stew + banana",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 731,
  },
  {
    name: "Kal dosai + sambar + chutney",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 735,
  },
  {
    name: "Samai (little millet) pongal + sambar",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 735,
  },
  {
    name: "Rava idli + sambar + chutney",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 714,
  },
  {
    name: "Jowar roti + brinjal palya + dal + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 814,
  },
  {
    name: "Neer dosa + veg saaru + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 710,
  },
  {
    name: "Akki rotti + chutney + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 777,
  },
  {
    name: "Kerala porotta + veg kurma + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 968,
  },
  {
    name: "Pathiri + veg curry + tea",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 735,
  },
  {
    name: "Wheat dosa + veg ishtu (stew)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 774,
  },
  {
    name: "Pulka + tomato pappu + gutti vankaya + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Ragi sangati + natukoora pappu + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 752,
  },
  {
    name: "Sajja (pearl millet) rotte + dal + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 796,
  },
  {
    name: "Bhakri + pithla + thecha + curd",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 796,
  },
  {
    name: "Varan bhaat + bhaji (light)",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 735,
  },
  {
    name: "Amboli + veg usal + sol kadhi",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Khichdi-kadhi + papad + chaas",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Thepla + chunda + chaas (light)",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 800,
  },
  {
    name: "Bajra roti + gatte + lehsun chutney + chaas",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 902,
  },
  {
    name: "Roti + bhutte ki kees + dal + chaas",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 817,
  },
  {
    name: "Pao + veg ros + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 777,
  },
  {
    name: "Phulka + dal + bhindi sabzi + curd + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Sarson da saag + makki di roti + curd",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 924,
  },
  {
    name: "Roti + mixed sabzi + dal + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 880,
  },
  {
    name: "Bajra roti + cholia sabzi + curd + ghee",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 880,
  },
  {
    name: "Tehri + raita + papad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 796,
  },
  {
    name: "Roti + dum aloo + dal + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 814,
  },
  {
    name: "Mandua roti + gahat dal + bhang chutney",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 858,
  },
  {
    name: "Siddu + dal + ghee",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 882,
  },
  {
    name: "Roti + dum aloo + rajma + haak saag",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 878,
  },
  {
    name: "Rice + dal + aloo bhaja + veg ghonto",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 770,
  },
  {
    name: "Roti + cholar dal + tarkari",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 796,
  },
  {
    name: "Roti + chana dal + aloo-gobhi + chokha",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 814,
  },
  {
    name: "Rice + dal + saag + aloo (light)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 731,
  },
  {
    name: "Roti + dalma + saaga + curd",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Rice + kadhi + bhaji + chutney",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 752,
  },
  {
    name: "Dal-bhat-tarkari + gundruk (light)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 748,
  },
  {
    name: "Rice + dali + bhaji + aloo pitika (light)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 710,
  },
  {
    name: "Rice + dal + sesame veg + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 714,
  },
  {
    name: "Chakhao/rice + kangshoi + eromba",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 714,
  },
  {
    name: "Rice + boiled veg + bamboo-shoot veg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 693,
  },
  {
    name: "Rice + veg godak + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 693,
  },
  {
    name: "Rice + bai (light) + boiled veg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 714,
  },
  {
    name: "Rice + boiled veg + bamboo shoot + chutney",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 693,
  },
  {
    name: "Multi-millet roti + mixed dal + sabzi + curd",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 792,
  },
  {
    name: "Parotta + chicken salna + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1012,
  },
  {
    name: "Kothu parotta (mutton) + salna",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1125,
  },
  {
    name: "Dosai + Chettinad chicken curry + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 946,
  },
  {
    name: "Chapati + country chicken kuzhambu + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 924,
  },
  {
    name: "Parotta + mutton kuzhambu",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1102,
  },
  {
    name: "Appam + fish curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 836,
  },
  {
    name: "Idiyappam + nandu (crab) masala",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 858,
  },
  {
    name: "Dosai + nethili (anchovy) fry + kuzhambu",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 902,
  },
  {
    name: "Porotta + chicken curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1035,
  },
  {
    name: "Pathiri + meat curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1058,
  },
  {
    name: "Kappa + meen (fish) curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 858,
  },
  {
    name: "Neer dosa + chicken ghee roast",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 990,
  },
  {
    name: "Akki rotti + pandi (pork) curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1150,
  },
  {
    name: "Chapati + chicken saaru",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 945,
  },
  {
    name: "Pulka + chicken kodi kura + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 924,
  },
  {
    name: "Hyderabadi haleem + naan",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1100,
  },
  {
    name: "Natukodi pulusu + jonna rotte",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 902,
  },
  {
    name: "Mutton rassa + bhakri",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1081,
  },
  {
    name: "Malvani fish thali (light) + bhakri",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 922,
  },
  {
    name: "Chicken curry + chapati (Dinner)",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 945,
  },
  {
    name: "Goan fish curry + rice",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 878,
  },
  {
    name: "Chicken cafreal + pao",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 990,
  },
  {
    name: "Laal maas + bajra roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1127,
  },
  {
    name: "Bhopali chicken rezala + roti",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1012,
  },
  {
    name: "Tandoori chicken + dal makhani + roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1081,
  },
  {
    name: "Chicken curry + phulka + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 968,
  },
  {
    name: "Mughlai mutton korma + roomali roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1080,
  },
  {
    name: "Seekh kebab + roomali roti + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1054,
  },
  {
    name: "Murgh korma + sheermal",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1035,
  },
  {
    name: "Yakhni + rice (light)",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 990,
  },
  {
    name: "Chha gosht + rice",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1012,
  },
  {
    name: "Kumaoni bhuna chicken + rice",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 968,
  },
  {
    name: "Macher jhol + rice (light)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 832,
  },
  {
    name: "Chicken kosha + paratha",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1058,
  },
  {
    name: "Egg curry + rice (ghar-style)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 900,
  },
  {
    name: "Egg curry + roti",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 880,
  },
  {
    name: "Country chicken curry + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 922,
  },
  {
    name: "Machha jhola + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 855,
  },
  {
    name: "Chicken tarkari + roti",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 945,
  },
  {
    name: "Tribal chicken curry + rice",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 902,
  },
  {
    name: "Chicken curry + rice (Assam)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 922,
  },
  {
    name: "Duck curry + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1081,
  },
  {
    name: "Doh-jem (pork) + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1104,
  },
  {
    name: "Smoked pork + bamboo shoot + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1127,
  },
  {
    name: "Fish eromba + rice + kangshoi",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 832,
  },
  {
    name: "Chicken thukpa + momos",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 943,
  },
  {
    name: "Berma (fish) + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 832,
  },
  {
    name: "Smoked pork + bai + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1012,
  },
  {
    name: "Smoked meat + bamboo shoot + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 1058,
  },
  {
    name: "Grilled chicken + millet roti + salad + curd",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 924,
  },
  // ── Diabetic-friendly ──
  {
    name: "Millet idli + sambar + chutney + no-sugar coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 351,
  },
  {
    name: "Ragi dosai + tomato chutney",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 375,
  },
  {
    name: "Adai (mixed dal) + avial",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 455,
  },
  {
    name: "Kambu (pearl millet) dosai + chutney + buttermilk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 403,
  },
  {
    name: "Egg + red-rice idiyappam + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 446,
  },
  {
    name: "Fish curry + small appam (1-2)",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Barnyard-millet ven pongal + sambar",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 446,
  },
  {
    name: "Thinai (foxtail) upma + sambar",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 390,
  },
  {
    name: "Oats-rava idli + sambar",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 364,
  },
  {
    name: "Jowar roti + cowpea palya + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 459,
  },
  {
    name: "Neer dosa (1-2) + chicken sukka",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 518,
  },
  {
    name: "Ragi rotti + chutney + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 429,
  },
  {
    name: "Ragi/wheat puttu + kadala curry",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 504,
  },
  {
    name: "Idiyappam + egg roast",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 459,
  },
  {
    name: "Veg wheat dosa + ishtu",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 432,
  },
  {
    name: "Pesarattu (moong) + ginger chutney",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 455,
  },
  {
    name: "Ragi sangati (small) + pappu charu",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 459,
  },
  {
    name: "Sajja (pearl millet) rotte + dal + curd (Diabetic-friendly)",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 473,
  },
  {
    name: "Moong/besan cheela + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 425,
  },
  {
    name: "Millet-rava veg upma + curd",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 390,
  },
  {
    name: "Egg bhurji + jowar bhakri (1)",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 500,
  },
  {
    name: "Khaman dhokla + green chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 412,
  },
  {
    name: "Multigrain methi thepla + curd",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 468,
  },
  {
    name: "Handvo + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 438,
  },
  {
    name: "Missi roti + curd + veg",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 486,
  },
  {
    name: "Egg-veg multigrain paratha + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 546,
  },
  {
    name: "Moong-paneer chilla + chutney",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 481,
  },
  {
    name: "Bajra khichdi (light) + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 473,
  },
  {
    name: "Savoury daliya (broken wheat) + veg + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 405,
  },
  {
    name: "Egg curry + 1 multigrain roti",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 486,
  },
  {
    name: "Mandua (ragi) roti + gahat dal",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 486,
  },
  {
    name: "Besan-veg cheela + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 425,
  },
  {
    name: "Egg + girda (1) + walnuts",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 520,
  },
  {
    name: "Veg oats khichuri (light) + tomato",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 418,
  },
  {
    name: "Egg curry + 2 baked atta luchi",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 500,
  },
  {
    name: "Sattu paratha (1) + curd",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Chana ghugni + millet flakes",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 442,
  },
  {
    name: "Baked dhuska + ghugni",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 486,
  },
  {
    name: "Millet chakuli pitha + ghuguni",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 442,
  },
  {
    name: "Chila (high-dal) + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 412,
  },
  {
    name: "Jolpan (chira + curd, no sugar) + nuts",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 416,
  },
  {
    name: "Veg millet thukpa (light)",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Boiled egg + small red rice + greens",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 446,
  },
  {
    name: "Fish + black rice (small) + kangshoi",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 462,
  },
  {
    name: "Smoked pork (small) + steamed veg + millet",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 518,
  },
  {
    name: "Egg bhurji + 1 multigrain poee",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 481,
  },
  {
    name: "Veg sannas (1) + chana ros",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 473,
  },
  {
    name: "Bajra raab/khichdi + chaas",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 459,
  },
  {
    name: "Sprouts + veg sundal + buttermilk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 375,
  },
  {
    name: "Diabetic power breakfast (oats-moong-veg + egg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Small hand-pounded rice + sambar + 2 poriyal + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 510,
  },
  {
    name: "Millet meals + kara kuzhambu + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 527,
  },
  {
    name: "Chettinad chicken + 2 multigrain dosai",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Arisi-paruppu (millet) sadam + brinjal + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Small sambar rice + greens + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 510,
  },
  {
    name: "Fish curry meals (millet rice)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Curd-millet rice + vatha kuzhambu + poriyal",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 510,
  },
  {
    name: "Samai (little millet) meals + dal + 2 veg",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 527,
  },
  {
    name: "Udupi millet meals (sambar, palya, kosambari)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 527,
  },
  {
    name: "Jowar roti oota + dal + palya + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Mangalore fish meals (red rice, small)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Coorg pandi curry + millet roti",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 665,
  },
  {
    name: "Kerala veg meals (matta rice, small)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Kerala fish meals (matta rice, small)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Andhra veg meals (millet, gongura, dal)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Ragi mudda + natukoora pappu + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Hyderabadi chicken + millet (1 cup)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 630,
  },
  {
    name: "Kolhapuri mutton + jowar bhakri",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 682,
  },
  {
    name: "Malvani fish thali (millet rice)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Veg pithla + jowar bhakri + koshimbir",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Gujarati diabetic thali (bajra rotla, dal, shaak)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Gatte ki sabzi + bajra roti + chaas (Diabetic-friendly)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 610,
  },
  {
    name: "Rajasthani dal + bajra roti + ker sangri",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Laal maas + bajra roti (lean)",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 682,
  },
  {
    name: "Bhopali chicken + 2 multigrain roti",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 630,
  },
  {
    name: "Goan fish curry + small rice",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Goan veg thali (small rice, dal, bhaji)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 527,
  },
  {
    name: "Punjabi: dal + paneer sabzi + 2 missi roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 629,
  },
  {
    name: "Rajma + 1 cup brown rice + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Chole + 2 multigrain roti + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 612,
  },
  {
    name: "Bajra khichdi + kadhi + curd (Diabetic-friendly)",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 595,
  },
  {
    name: "Awadhi veg: tehri (millet) + raita",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Awadhi mutton + 1 cup brown rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 648,
  },
  {
    name: "Garhwali bhatt dal + mandua roti",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 629,
  },
  {
    name: "Himachali rajma-madra + small rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 595,
  },
  {
    name: "Kashmiri rajma + small rice + haak",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Bengali fish thali (small rice)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Bengali veg: small rice + dal + shukto + posto",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 527,
  },
  {
    name: "Champaran mutton (lean) + 2 roti",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 648,
  },
  {
    name: "Tribal chicken + millet + saag",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Odia dalma + small rice + saaga",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Chhattisgarhi veg (millet) + dal + bhaji",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Assamese non-veg (small rice, masor tenga)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Khasi pork (lean) + small rice + greens",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 648,
  },
  {
    name: "Naga smoked pork + small rice + bamboo veg",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 648,
  },
  {
    name: "Manipuri fish eromba + black rice (small)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Sikkimese dal-bhat (millet) + gundruk",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Tripuri berma fish + small rice + greens",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Mizo bai + small rice + lean pork",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Arunachali smoked meat + bamboo + small rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 630,
  },
  {
    name: "Chapati (2) + veg kurma + rasam",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Egg + 2 millet dosai + salna",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Adai + avial + buttermilk",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Ragi kali + kara kuzhambu + curd (Diabetic-friendly)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Idiyappam (small) + veg kurma",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Appam (1-2) + fish curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 544,
  },
  {
    name: "Kal dosai (millet) + sambar",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Foxtail-millet pongal + sambar",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Oats-rava idli (2) + sambar",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Jowar roti (2) + dal + palya + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Neer dosa (1-2) + chicken ghee roast (lean)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Akki rotti (millet mix) + chutney + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Kerala porotta-free: wheat dosa + veg kurma",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Kappa (small) + meen (fish) curry",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 561,
  },
  {
    name: "Pulka (2) + tomato pappu + gutti vankaya",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Ragi sangati (small) + chicken pulusu",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Bhakri (2) + pithla + thecha",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Egg curry + 2 jowar bhakri",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Khichdi-kadhi (bajra) + papad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Multigrain thepla (2) + chaas + sabzi",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 576,
  },
  {
    name: "Bajra roti (2) + gatte + chaas",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Lean laal maas + 2 bajra roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 646,
  },
  {
    name: "Roti (2) + bhutte kees + dal",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Pao-free: 2 multigrain roti + veg ros",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Chicken cafreal (lean) + 2 multigrain roti",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 629,
  },
  {
    name: "Phulka (2) + dal + bhindi + curd",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Sarson saag + 1 makki roti + curd",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Roti (2) + mixed sabzi + dal + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 610,
  },
  {
    name: "Bajra roti (2) + cholia sabzi + curd",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 610,
  },
  {
    name: "Tehri (millet, small) + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Murgh korma (light) + 2 multigrain roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 629,
  },
  {
    name: "Yakhni (lean) + small rice + haak",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Chha gosht (lean) + 2 roti",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 629,
  },
  {
    name: "Mandua roti (2) + gahat dal + sabzi",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Light fish jhol + small rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 561,
  },
  {
    name: "Bengali veg: 2 roti + cholar dal + tarkari",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Egg curry + 2 multigrain roti",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Country chicken + millet + saag",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Roti (2) + dalma + saaga + curd",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 578,
  },
  {
    name: "Rice (small) + kadhi + bhaji",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Dal-bhat (millet, small) + gundruk",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Chicken thukpa (light) + few momos",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Rice (small) + dali + aloo pitika + bhaji",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Doh-jem pork (lean) + small rice + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 629,
  },
  {
    name: "Smoked pork (lean) + bamboo veg + small rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 629,
  },
  {
    name: "Fish eromba + small rice + kangshoi",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 561,
  },
  {
    name: "Berma fish + small rice + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 561,
  },
  {
    name: "Lean pork + bai + small rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 595,
  },
  {
    name: "Lean smoked meat + bamboo + small rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 612,
  },
  {
    name: "Diabetic light dinner (grilled protein + millet roti + salad)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 594,
  },
  // ── Fat-loss ──
  {
    name: "Steamed idli (2) + extra-veg sambar + sprouts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 336,
  },
  {
    name: "Ragi adai (mixed dal) + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 392,
  },
  {
    name: "Adai + light avial",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Millet pongal (small) + sambar + sprouts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 375,
  },
  {
    name: "Boiled eggs (3) + small idiyappam + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 392,
  },
  {
    name: "Steamed fish + 1 appam + greens",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 377,
  },
  {
    name: "Moong sundal + buttermilk + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 364,
  },
  {
    name: "Foxtail-millet veg upma + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Oats idli + sambar + sprouts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 354,
  },
  {
    name: "Jowar roti (1) + cowpea palya + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Egg + neer dosa (1) + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 435,
  },
  {
    name: "Ragi rotti (1) + curd + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 392,
  },
  {
    name: "Steamed kadala + small puttu + veg",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Egg roast (2) + 1 idiyappam + greens",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 420,
  },
  {
    name: "Veg oats ada + sambar",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Pesarattu (moong) + ginger chutney (Fat-loss)",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Ragi java (porridge) + sprouts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 345,
  },
  {
    name: "Millet rotte + dal + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 392,
  },
  {
    name: "Moong-paneer cheela + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Sprouts usal + veg (light)",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 378,
  },
  {
    name: "Egg bhurji + veg + small jowar bhakri",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 435,
  },
  {
    name: "Khaman dhokla + green chutney (no sugar)",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Moong-besan chilla + curd",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Oats handvo + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Paneer-veg besan chilla + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Egg-white veg omelette + 1 multigrain roti",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 392,
  },
  {
    name: "Moong-paneer chilla + mint chutney",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Bajra-moong khichdi (light) + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 377,
  },
  {
    name: "Savoury oats + veg + sprouts",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Egg curry (light) + 1 multigrain roti",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 406,
  },
  {
    name: "Mandua roti (1) + gahat dal + veg",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Besan-veg cheela + curd (Fat-loss)",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Boiled eggs (3) + greens + walnuts (few)",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 390,
  },
  {
    name: "Veg-moong oats khichuri (light)",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 360,
  },
  {
    name: "Egg curry (light) + veg + 1 atta roti",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 406,
  },
  {
    name: "Savoury sattu drink + sattu paratha (1)",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Chana ghugni + veg + millet flakes",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Baked dhuska (small) + ghugni",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Besan chilla + ghuguni",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 429,
  },
  {
    name: "High-dal chila + chutney",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 392,
  },
  {
    name: "Chira + curd (no sugar) + sprouts",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 377,
  },
  {
    name: "Veg millet thukpa (broth, light)",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 330,
  },
  {
    name: "Boiled eggs (2) + steamed greens + small rice",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 392,
  },
  {
    name: "Steamed fish + kangshoi + small black rice",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 392,
  },
  {
    name: "Lean smoked pork (small) + steamed veg",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 420,
  },
  {
    name: "Egg bhurji + veg + 1 multigrain poee",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 435,
  },
  {
    name: "Sprouts + chana ros + small sannas",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Moong dal chilla + chaas",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Greek-style curd + sprouts + flax + cucumber",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 286,
  },
  {
    name: "Veg oats + 2 boiled eggs + greens",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 375,
  },
  {
    name: "Grilled fish + small millet rice + sambar + 2 poriyal",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 513,
  },
  {
    name: "Chicken Chettinad (less oil) + 2 ragi dosai + salad",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 532,
  },
  {
    name: "Adai + avial + extra greens",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 518,
  },
  {
    name: "Millet-dal kichadi + brinjal roast + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Small sambar rice + keerai + sprouts + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 494,
  },
  {
    name: "Fish curry + grilled fish + small millet rice",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 524,
  },
  {
    name: "Curd millet-rice + vatha kuzhambu + poriyal",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 486,
  },
  {
    name: "Little-millet rice + dal + 2 veg + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 502,
  },
  {
    name: "Udupi millet meals + kosambari + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Jowar roti (2) + dal + palya + curd (Fat-loss)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 518,
  },
  {
    name: "Mangalore grilled fish + small red rice",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 524,
  },
  {
    name: "Lean chicken curry + 2 ragi roti + salad",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 540,
  },
  {
    name: "Kerala veg meals (small matta rice)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Kerala grilled fish meals (small matta rice)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 524,
  },
  {
    name: "Andhra veg meals (millet, gongura, dal) (Fat-loss)",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Ragi mudda (small) + greens dal + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Grilled chicken + 1 cup millet rice + raita",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 540,
  },
  {
    name: "Lean mutton rassa + 2 jowar bhakri + salad",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 562,
  },
  {
    name: "Malvani grilled fish + small millet rice",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 524,
  },
  {
    name: "Besan pithla + 2 jowar bhakri + koshimbir",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 518,
  },
  {
    name: "Gujarati fat-loss thali (bajra rotla, dal, shaak)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 511,
  },
  {
    name: "Gatte (besan) sabzi + 2 bajra roti + chaas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 525,
  },
  {
    name: "Panchmel dal + 2 bajra roti + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 518,
  },
  {
    name: "Lean laal maas + 2 bajra roti + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 562,
  },
  {
    name: "Light chicken korma + 2 multigrain roti",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 540,
  },
  {
    name: "Goan grilled fish curry + small rice + salad",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 513,
  },
  {
    name: "Goan veg thali (small rice, dal, bhaji) (Fat-loss)",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 502,
  },
  {
    name: "Dal + paneer-veg sabzi + 2 missi roti + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 562,
  },
  {
    name: "Rajma + 1 cup brown rice + big salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 524,
  },
  {
    name: "Chole + 2 multigrain roti + salad + raita",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 540,
  },
  {
    name: "Bajra-moong khichdi + kadhi + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Millet tehri + grilled paneer + raita",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 551,
  },
  {
    name: "Lean mutton curry + 1 cup brown rice + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 551,
  },
  {
    name: "Black-soy (bhatt) dal + mandua roti + veg",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 551,
  },
  {
    name: "Rajma/chana madra (low cream) + small rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 532,
  },
  {
    name: "Rajma + small rice + haak + salad",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 524,
  },
  {
    name: "Bengali light fish thali (small rice)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 502,
  },
  {
    name: "Bengali veg (small rice + dal + shukto + posto)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 494,
  },
  {
    name: "Lean Champaran mutton + 2 roti + salad",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 562,
  },
  {
    name: "Country chicken + millet + saag (Fat-loss)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 532,
  },
  {
    name: "Dalma + small rice + saaga + curd",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Chhattisgarhi millet + dal + bhaji",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 513,
  },
  {
    name: "Assamese masor tenga + small rice + bhaji",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 502,
  },
  {
    name: "Lean Khasi pork + small rice + greens",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 551,
  },
  {
    name: "Lean Naga smoked pork + small rice + bamboo veg",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 551,
  },
  {
    name: "Manipuri fish eromba + small black rice",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 502,
  },
  {
    name: "Sikkim millet dal-bhat + gundruk",
    culture: "East Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 502,
  },
  {
    name: "Tripuri berma fish + small rice + greens (Fat-loss)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 502,
  },
  {
    name: "Mizo bai + small rice + lean pork (Fat-loss)",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 524,
  },
  {
    name: "Fat-loss power lunch (grilled chicken + quinoa + big salad)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 532,
  },
  {
    name: "Grilled fish + 1 millet dosai + big salad",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Chicken (less oil) + 2 ragi dosai + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 472,
  },
  {
    name: "Adai + avial + buttermilk (Fat-loss)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 472,
  },
  {
    name: "Ragi kali + kara kuzhambu + curd (Fat-loss)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 438,
  },
  {
    name: "Veg + sprouts soup + 1 millet dosai",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 374,
  },
  {
    name: "Grilled fish + appam (1) + greens",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 435,
  },
  {
    name: "Millet kal dosai + sambar + salad",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Foxtail-millet pongal (small) + sambar",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 438,
  },
  {
    name: "Oats-rava idli (2) + sambar + salad",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 401,
  },
  {
    name: "Jowar roti (2) + dal + palya + curd (Fat-loss)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 483,
  },
  {
    name: "Grilled chicken ghee-roast (lean) + 1 neer dosa + salad",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 490,
  },
  {
    name: "Ragi rotti (1) + veg + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Whole-wheat dosa + veg kurma + salad",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 455,
  },
  {
    name: "Grilled fish + small kappa + greens",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 442,
  },
  {
    name: "Phulka (2) + tomato pappu + gutti vankaya",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 472,
  },
  {
    name: "Small ragi sangati + chicken pulusu (lean)",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  {
    name: "Jowar bhakri (2) + besan pithla + thecha",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 483,
  },
  {
    name: "Egg curry (light) + 2 jowar bhakri + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  {
    name: "Bajra-moong khichdi + kadhi (no sugar) + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 455,
  },
  {
    name: "Multigrain thepla (2) + sabzi + chaas",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 476,
  },
  {
    name: "Bajra roti (2) + gatte + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 483,
  },
  {
    name: "Lean laal maas + 2 bajra roti + salad (Fat-loss)",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 508,
  },
  {
    name: "Multigrain roti (2) + dal + sabzi + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 472,
  },
  {
    name: "Lean chicken cafreal + 2 multigrain roti + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 490,
  },
  {
    name: "Phulka (2) + dal + bhindi + curd + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 462,
  },
  {
    name: "Tandoori chicken + dal + 1 roti + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 497,
  },
  {
    name: "Roti (2) + paneer-veg sabzi + dal + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 508,
  },
  {
    name: "Bajra roti (2) + cholia sabzi + curd (Fat-loss)",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 490,
  },
  {
    name: "Light murgh curry + 2 multigrain roti + salad",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 490,
  },
  {
    name: "Lean yakhni + small rice + haak",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 490,
  },
  {
    name: "Lean chha gosht + 2 roti + dal",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 497,
  },
  {
    name: "Mandua roti (2) + gahat dal + sabzi (Fat-loss)",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 490,
  },
  {
    name: "Light fish jhol + small rice + dal",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 455,
  },
  {
    name: "Cholar dal + 2 roti + veg tarkari",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 483,
  },
  {
    name: "Egg curry (light) + 2 multigrain roti + salad",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  {
    name: "Country chicken + millet (small) + saag",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  {
    name: "Roti (2) + dalma + saaga + curd (Fat-loss)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 472,
  },
  {
    name: "Small rice + kadhi + bhaji + salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Millet dal-bhat (small) + gundruk",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Light chicken thukpa + few steamed momos",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Small rice + dali + aloo pitika + bhaji",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Lean doh-jem pork + small rice + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 497,
  },
  {
    name: "Lean smoked pork + bamboo veg + small rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 497,
  },
  {
    name: "Fish eromba + small rice + kangshoi (Fat-loss)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Berma fish + small rice + greens (Fat-loss)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 448,
  },
  {
    name: "Lean pork + bai + small rice (Fat-loss)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 472,
  },
  {
    name: "Lean smoked meat + bamboo + small rice (Fat-loss)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  {
    name: "2 multigrain roti + veg ros + big salad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 448,
  },
  {
    name: "Paneer bhurji + 2 phulka + big salad",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 508,
  },
  {
    name: "Grilled chicken/paneer + millet roti + big salad",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 483,
  },
  // ── Muscle-gain ──
  {
    name: "Pongal + sambar + 2 boiled eggs + filter coffee (milk)",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 665,
  },
  {
    name: "Set dosa (3) + paneer kurma + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 720,
  },
  {
    name: "Adai + avial + ghee + buttermilk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 741,
  },
  {
    name: "Ragi-dal dosai (3) + egg + chutney + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Idiyappam + egg curry + coconut milk + nuts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 780,
  },
  {
    name: "Appam (3) + chicken stew + banana",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Pongal + medu vada (2) + sambar + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 780,
  },
  {
    name: "Foxtail pongal + 3 eggs + sambar",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 722,
  },
  {
    name: "Masala dosa (2) + paneer + sambar + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 740,
  },
  {
    name: "Jowar roti (3) + cowpea palya + curd + ghee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 741,
  },
  {
    name: "Neer dosa (4) + chicken sukka + coffee",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 720,
  },
  {
    name: "Ragi mudde + chicken saaru + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Puttu + kadala curry + egg + banana + nuts",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 780,
  },
  {
    name: "Appam (3) + egg roast + coconut milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 780,
  },
  {
    name: "Puttu + green-gram curry + ghee + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 722,
  },
  {
    name: "Pesarattu (3) + upma + ghee + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 740,
  },
  {
    name: "Ragi sangati + chicken pulusu + curd",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Pesara/millet rotte + egg + dal + milk",
    culture: "South Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Paneer-moong cheela (3) + curd + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 722,
  },
  {
    name: "Misal pav (2 pav) + buttermilk + egg",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 760,
  },
  {
    name: "Egg bhurji (3 egg) + 2 jowar bhakri + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 760,
  },
  {
    name: "Khaman (4) + chutney + thepla + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 741,
  },
  {
    name: "Thepla (3) + chunda + curd + peanuts",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 800,
  },
  {
    name: "Handvo + chutney + paneer + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 741,
  },
  {
    name: "Aloo-paneer paratha (2) + curd + butter + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 861,
  },
  {
    name: "Egg-keema paratha (2) + curd + lassi",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 882,
  },
  {
    name: "Moong-paneer chilla (3) + chutney + milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 740,
  },
  {
    name: "Bajra khichdi + ghee + curd + jaggery-free milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 740,
  },
  {
    name: "Stuffed paratha (2) + egg + curd",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 820,
  },
  {
    name: "Egg curry + 3 multigrain roti + milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 758,
  },
  {
    name: "Mandua paratha (2) + gahat dal + ghee + milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 760,
  },
  {
    name: "Besan-paneer cheela (3) + curd + milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 760,
  },
  {
    name: "Eggs (4) + 2 girda + walnuts + milk",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 840,
  },
  {
    name: "Egg-moong oats khichuri + ghee + milk",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 738,
  },
  {
    name: "Cholar dal + 4 luchi + egg",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 882,
  },
  {
    name: "Sattu paratha (2) + curd + milk + jaggery-free",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 820,
  },
  {
    name: "Chana ghugni + chura + egg + milk",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 740,
  },
  {
    name: "Dhuska (3) + ghugni + egg",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 799,
  },
  {
    name: "Chakuli pitha (3) + ghuguni + egg + milk",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 779,
  },
  {
    name: "Chila (3) + paneer + chutney + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 740,
  },
  {
    name: "Chira-doi + banana + peanuts + milk",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 800,
  },
  {
    name: "Millet thukpa + egg + chicken",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 697,
  },
  {
    name: "Eggs (3) + red rice + pork (small) + greens",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 799,
  },
  {
    name: "Fish + black rice + kangshoi + egg",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 758,
  },
  {
    name: "Smoked pork + sticky rice + greens + egg",
    culture: "East Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 840,
  },
  {
    name: "Egg bhurji + 2 poee + chorizo (small) + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 861,
  },
  {
    name: "Sannas (3) + chana ros + egg + milk",
    culture: "West Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 758,
  },
  {
    name: "Bajra raab + paratha + chaas + peanuts",
    culture: "North Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 780,
  },
  {
    name: "Mass-gain bowl: oats + milk + banana + peanut butter + eggs",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 840,
  },
  {
    name: "Paneer + chana + multigrain toast + banana shake",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 800,
  },
  {
    name: "Chicken biryani + raita + egg + salad",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 900,
  },
  {
    name: "Mutton kuzhambu + rice + appalam + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Chettinad chicken + rice + egg + appalam",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Paruppu sadam + ghee + chicken fry + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Sambar rice + ghee + 2 egg + poriyal",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 918,
  },
  {
    name: "Fish curry + rice + fish fry + thoran",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Curd rice + vatha kuzhambu + chicken fry",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 918,
  },
  {
    name: "Millet meals + dal + ghee + paneer + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 925,
  },
  {
    name: "Udupi meals + ghee + paneer palya + payasa",
    culture: "South Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 943,
  },
  {
    name: "Jowar roti (3) + dal + chicken + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 943,
  },
  {
    name: "Mangalore fish meals + ghee rice",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 988,
  },
  {
    name: "Donne chicken biryani + raita + egg",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Kerala meals + ghee + fish curry + fry + thoran",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 988,
  },
  {
    name: "Malabar chicken biryani + raita + egg",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 994,
  },
  {
    name: "Andhra chicken meals + ghee + rasam + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Ragi mudda + chicken pulusu + ghee + curd",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 943,
  },
  {
    name: "Hyderabadi chicken biryani + mirchi salan + raita",
    culture: "South Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 994,
  },
  {
    name: "Kolhapuri mutton + rice + bhakri + kanda",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1014,
  },
  {
    name: "Malvani fish thali + rice + sol kadhi",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 988,
  },
  {
    name: "Paneer-rich Maharashtrian thali + ghee",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 969,
  },
  {
    name: "Gujarati thali + ghee + paneer shaak + sweet",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1046,
  },
  {
    name: "Gatte sabzi + bajra roti (3) + ghee + chaas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1020,
  },
  {
    name: "Dal-baati-churma + gatte + ghee",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1198,
  },
  {
    name: "Laal maas + bajra roti (3) + rice + chaas",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1092,
  },
  {
    name: "Bhopali gosht korma + rice + roti",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1040,
  },
  {
    name: "Goan fish curry + rice + prawn + sannas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 988,
  },
  {
    name: "Goan pork vindaloo + rice + sannas",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1118,
  },
  {
    name: "Butter chicken + naan + jeera rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1118,
  },
  {
    name: "Rajma + rice + ghee + paneer + lassi",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 969,
  },
  {
    name: "Chole + 3 bhature + lassi",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 1170,
  },
  {
    name: "Bajra khichdi + kadhi + ghee + curd + jaggery-free",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 943,
  },
  {
    name: "Awadhi mutton biryani + salan + raita + egg",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1020,
  },
  {
    name: "Tehri + dal + paneer + raita + ghee",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 969,
  },
  {
    name: "Bhatt dal + mandua roti (3) + ghee + rice",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 994,
  },
  {
    name: "Rajma madra + rice + dal + ghee",
    culture: "North Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 994,
  },
  {
    name: "Rogan josh + rice + yakhni + haak",
    culture: "North Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1066,
  },
  {
    name: "Bengali fish thali + rice + fry + dal",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Kosha mangsho + rice + luchi",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1092,
  },
  {
    name: "Champaran mutton + rice + roti",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1040,
  },
  {
    name: "Country chicken + rice + ghee + saag",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Odia mutton kassa + rice + dalma",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1040,
  },
  {
    name: "Chicken curry + rice + ghee + bhaji",
    culture: "West Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 969,
  },
  {
    name: "Assamese duck + rice + dali + bhaji",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1066,
  },
  {
    name: "Khasi jadoh (pork rice) + doh-neiiong",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1092,
  },
  {
    name: "Naga smoked pork + sticky rice + axone",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1092,
  },
  {
    name: "Manipuri fish + black rice + eromba + egg",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Sikkimese pork + dal-bhat + gundruk",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1040,
  },
  {
    name: "Tripuri berma fish + rice + chakhwi + egg",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 962,
  },
  {
    name: "Mizo bai + rice + smoked pork",
    culture: "East Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1014,
  },
  {
    name: "Mass-gain bowl: rice + rajma + chicken + ghee + curd",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 1020,
  },
  {
    name: "Parotta (2) + chicken salna + egg + raita",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Kothu parotta (mutton) + salna + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 987,
  },
  {
    name: "Dosai (3) + Chettinad chicken + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Chapati (3) + country chicken kuzhambu + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Parotta (2) + mutton kuzhambu + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Appam (3) + fish curry + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 846,
  },
  {
    name: "Kal dosai (3) + paneer kurma + milk",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 828,
  },
  {
    name: "Pongal + 3 eggs + sambar + ghee",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 851,
  },
  {
    name: "Rava idli (4) + sambar + paneer + milk",
    culture: "South Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 805,
  },
  {
    name: "Jowar roti (3) + dal + chicken + ghee",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 893,
  },
  {
    name: "Neer dosa (4) + chicken ghee roast",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 916,
  },
  {
    name: "Akki rotti (2) + chicken saaru + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 851,
  },
  {
    name: "Porotta (2) + chicken curry + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Kappa + beef ularthiyathu + egg",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Pathiri (3) + chicken curry + milk",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Phulka (3) + tomato pappu + chicken fry + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Ragi sangati + chicken pulusu + ghee + curd",
    culture: "South Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 893,
  },
  {
    name: "Bhakri (3) + mutton rassa + rice",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Egg curry (3 egg) + 3 bhakri + rice",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 893,
  },
  {
    name: "Khichdi + kadhi + ghee + paneer + papad",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 893,
  },
  {
    name: "Thepla (3) + sabzi + paneer + chaas",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 897,
  },
  {
    name: "Bajra roti (3) + gatte + ghee + chaas",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 916,
  },
  {
    name: "Laal maas + 3 bajra roti + rice",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Roti (3) + bhutte kees + dal + ghee",
    culture: "West Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 870,
  },
  {
    name: "Chicken cafreal + 2 poee + rice",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Phulka (3) + dal makhani + paneer + curd",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 940,
  },
  {
    name: "Tandoori chicken + dal makhani + naan",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 987,
  },
  {
    name: "Roti (3) + paneer butter masala + dal + raita",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 964,
  },
  {
    name: "Bajra roti (3) + cholia sabzi + curd + ghee",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 893,
  },
  {
    name: "Murgh korma + 3 multigrain roti + rice",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Yakhni + rice + roti + haak",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Chha gosht + rice + 2 roti + dal",
    culture: "North Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Mandua roti (3) + gahat dal + ghee + rice",
    culture: "North Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 916,
  },
  {
    name: "Fish jhol + rice + fry + dal",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 893,
  },
  {
    name: "Cholar dal + 4 luchi + egg curry",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Egg curry (3) + 3 multigrain roti + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Country chicken + rice + ghee + saag (Muscle-gain)",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 916,
  },
  {
    name: "Roti (3) + dalma + saaga + ghee + curd",
    culture: "East Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 870,
  },
  {
    name: "Rice + chicken curry + ghee + bhaji",
    culture: "West Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 893,
  },
  {
    name: "Pork + dal-bhat + gundruk",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Chicken thukpa + momos (6) + egg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 846,
  },
  {
    name: "Rice + dali + duck + bhaji",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Doh-jem pork + rice + greens + egg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 964,
  },
  {
    name: "Smoked pork + sticky rice + bamboo veg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 987,
  },
  {
    name: "Fish eromba + rice + kangshoi + egg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Berma fish + rice + chakhwi + egg",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 870,
  },
  {
    name: "Lean pork + bai + rice",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 916,
  },
  {
    name: "Smoked meat + bamboo + rice + greens",
    culture: "East Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  {
    name: "Paneer bhurji + 3 phulka + dal + milk",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 940,
  },
  {
    name: "Mass-gain plate: grilled chicken + rice + dal + ghee + curd",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 940,
  },
  // ── Pregnancy & Postpartum ──
  {
    name: "Ragi dosa + sambar + coconut chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Palak-moong dal khichdi + curd",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Methi thepla + curd (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 536,
  },
  {
    name: "Paneer paratha + curd",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 630,
  },
  {
    name: "Rajma + brown rice + salad",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 561,
  },
  {
    name: "Chole + roti + salad",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Cooked sprouts curry + roti",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Besan chilla + mint chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 493,
  },
  {
    name: "Vegetable dalia upma",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Cooked moong sundal",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 300,
  },
  {
    name: "Palak paneer + roti (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 640,
  },
  {
    name: "Dal palak + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Ragi malt porridge + nuts",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 464,
  },
  {
    name: "Curd rice + pomegranate (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 390,
  },
  {
    name: "Vegetable idli + sambar",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 405,
  },
  {
    name: "Til-jaggery laddoo",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 212,
  },
  {
    name: "Date + nut energy balls",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 180,
  },
  {
    name: "Mixed veg poha",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 464,
  },
  {
    name: "Vegetable oats",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 406,
  },
  {
    name: "Lentil soup + multigrain toast",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Paneer bhurji + roti (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 651,
  },
  {
    name: "Aloo-methi + dal + roti",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Vegetable pulao + raita (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 576,
  },
  {
    name: "Beetroot-carrot thoran + dal + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Banana-peanut butter milk smoothie",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 390,
  },
  {
    name: "Fruit + curd bowl",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 300,
  },
  {
    name: "Boiled eggs (2) + toast + milk",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 464,
  },
  {
    name: "Egg curry + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 560,
  },
  {
    name: "Chicken curry + rice + salad",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Grilled chicken + roti + veg",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Rohu fish curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Egg bhurji + paratha (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 600,
  },
  {
    name: "Chicken clear soup + bread",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 420,
  },
  {
    name: "Small sardine curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Egg dosa + chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 495,
  },
  {
    name: "Mild chicken biryani + raita",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 644,
  },
  {
    name: "Methi-egg paratha + curd",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 600,
  },
  {
    name: "Lean mutton curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 660,
  },
  {
    name: "Well-cooked prawn masala + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Egg-spinach scramble + toast",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 493,
  },
  {
    name: "Lean chicken keema + peas + roti",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 608,
  },
  {
    name: "Small mackerel fry + rasam + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Boiled egg + cooked-sprouts chaat",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Non-Veg",
    kcal: 345,
  },
  {
    name: "Chicken stew + appam",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Egg curry + idiyappam",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 560,
  },
  {
    name: "Grilled fish + millet roti + salad",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 560,
  },
  {
    name: "Chicken-veg clear soup",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Non-Veg",
    kcal: 300,
  },
  {
    name: "Egg-paneer bhurji + roti",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 656,
  },
  {
    name: "Fish moilee (low-mercury) + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Mixed dal + chicken + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 627,
  },
  {
    name: "Ragi-almond porridge + dates",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 508,
  },
  {
    name: "Paneer-veg paratha + curd",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 645,
  },
  {
    name: "Spinach-dal khichdi + ghee + curd",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Rajma + rice + curd",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 594,
  },
  {
    name: "Methi thepla + paneer + curd",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 630,
  },
  {
    name: "Til-gud + dry-fruit laddoo",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 230,
  },
  {
    name: "Soaked figs-dates + milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 432,
  },
  {
    name: "Palak paneer + 2 roti",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 656,
  },
  {
    name: "Curd rice + pomegranate + ghee",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Moong-besan chilla + chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 508,
  },
  {
    name: "Vegetable dalia + milk",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 464,
  },
  {
    name: "Lauki-chana dal + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Sweet potato + curd bowl",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 325,
  },
  {
    name: "Multigrain veg pulao + raita",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 592,
  },
  {
    name: "Ragi dosa + sambar + chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Almond-milk + soaked nuts",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 408,
  },
  {
    name: "Mixed veg + dal + small rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Oats-banana porridge + nuts",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 478,
  },
  {
    name: "Paneer bhurji + roti (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 651,
  },
  {
    name: "Sabudana-peanut khichdi + curd",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 520,
  },
  {
    name: "Vegetable upma + coconut chutney",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 435,
  },
  {
    name: "Spinach-corn sandwich + milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 504,
  },
  {
    name: "Drumstick (moringa) dal + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Dates-nut milkshake",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 455,
  },
  {
    name: "Khichdi + kadhi + ghee",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 544,
  },
  {
    name: "Fruit-yogurt-oats parfait",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 364,
  },
  {
    name: "Boiled eggs (2) + paratha + milk",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 555,
  },
  {
    name: "Chicken curry + rice + curd",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 627,
  },
  {
    name: "Egg curry + 2 roti",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Rohu fish curry + rice + greens",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Chicken-veg soup + toast",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 450,
  },
  {
    name: "Small sardine curry + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Egg-spinach paratha + curd",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 600,
  },
  {
    name: "Lean mutton soup + rice (small)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Chicken keema (lean) + roti",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 608,
  },
  {
    name: "Egg-paneer bhurji + roti (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 656,
  },
  {
    name: "Small mackerel curry + rasam + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Chicken stew + appam (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 592,
  },
  {
    name: "Boiled egg + nuts + milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Non-Veg",
    kcal: 468,
  },
  {
    name: "Fish moilee (low-mercury) + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Egg dosa + chutney + sambar",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 510,
  },
  {
    name: "Grilled chicken + millet roti + salad",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 592,
  },
  {
    name: "Prawn (cooked) pulao (small) + raita",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 592,
  },
  {
    name: "Chicken biryani (mild) + raita",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 644,
  },
  {
    name: "Egg curry + idiyappam (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Fish (small) fry + curd rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Chicken-moringa soup + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 528,
  },
  {
    name: "Egg-veg fried rice (light)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Lean chicken + dal + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 627,
  },
  {
    name: "Sardine-moringa curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Gondh (edible-gum) laddoo + warm milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 282,
  },
  {
    name: "Methi (fenugreek) laddoo",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 253,
  },
  {
    name: "Halim (garden cress) kheer",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 396,
  },
  {
    name: "Shatavari kheer / milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 352,
  },
  {
    name: "Moong dal khichdi + ghee",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Methi thepla + curd (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 555,
  },
  {
    name: "Dalia (broken wheat) porridge + nuts",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 480,
  },
  {
    name: "Bajra-methi khichdi + ghee",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 560,
  },
  {
    name: "Palak-dal + rice + ghee",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 528,
  },
  {
    name: "Lauki (bottle gourd) sabzi + roti + dal",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 465,
  },
  {
    name: "Panjiri (whole-wheat + ghee + nuts)",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 282,
  },
  {
    name: "Dill (suva) sabzi + roti",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Garlic rasam + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 420,
  },
  {
    name: "Oats porridge + flax + milk",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 450,
  },
  {
    name: "Ragi malt + jaggery + nuts",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 493,
  },
  {
    name: "Paneer bhurji + roti (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 636,
  },
  {
    name: "Sesame (til) laddoo + milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 258,
  },
  {
    name: "Moong-sprouts soup (cooked)",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 350,
  },
  {
    name: "Vegetable + dal + rice (light)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 512,
  },
  {
    name: "Date-nut laddoo",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 205,
  },
  {
    name: "Ajwain-jeera-saunf herbal water",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 38,
  },
  {
    name: "Badam (almond) milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 425,
  },
  {
    name: "Multigrain veg pulao + raita (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Veg",
    kcal: 592,
  },
  {
    name: "Methi-dana water + moong chilla",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Veg",
    kcal: 478,
  },
  {
    name: "Lauki-moong dal soup",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Veg",
    kcal: 377,
  },
  {
    name: "Fruit + curd + nuts bowl",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Veg",
    kcal: 364,
  },
  {
    name: "Boiled eggs (2) + toast + milk (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 478,
  },
  {
    name: "Chicken soup (clear) + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 512,
  },
  {
    name: "Chicken curry + rice + curd (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Egg curry + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 560,
  },
  {
    name: "Rohu fish curry + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 578,
  },
  {
    name: "Methi-chicken curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Small sardine curry + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Egg-spinach scramble + toast (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 493,
  },
  {
    name: "Lean mutton soup + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Chicken keema (lean) + roti (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 592,
  },
  {
    name: "Egg-paneer bhurji + roti (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 656,
  },
  {
    name: "Fish (small) moilee + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 594,
  },
  {
    name: "Boiled egg + dates + milk",
    culture: "Pan-Indian",
    course: "Snack",
    diet: "Non-Veg",
    kcal: 438,
  },
  {
    name: "Garlic-chicken rasam + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 512,
  },
  {
    name: "Chicken stew + appam (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Egg dosa + chutney (Preg)",
    culture: "Pan-Indian",
    course: "Breakfast",
    diet: "Non-Veg",
    kcal: 510,
  },
  {
    name: "Fish-moringa curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Chicken-veg khichdi (soft)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 544,
  },
  {
    name: "Egg curry + idiyappam (Preg)",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 560,
  },
  {
    name: "Mutton bone broth + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 528,
  },
  {
    name: "Grilled chicken + millet roti + dal",
    culture: "Pan-Indian",
    course: "Dinner",
    diet: "Non-Veg",
    kcal: 592,
  },
  {
    name: "Egg-veg fried rice (light) (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 576,
  },
  {
    name: "Sardine-methi curry + rice",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 610,
  },
  {
    name: "Chicken-moringa soup + rice (Preg)",
    culture: "Pan-Indian",
    course: "Lunch",
    diet: "Non-Veg",
    kcal: 528,
  },
];

type SlotFraction = Record<"Breakfast" | "Lunch" | "Snack" | "Dinner", number>;

// ─── Slot targets as fraction of daily TDEE ──────────────────────────────────
// Default split used when the client doesn't send a valid meal_split. MUST match
// the frontend default (planner.tsx mealSplitPct = 25/35/10/30) so the calories
// the generator SELECTS against equal the calories the UI DISPLAYS.
const SLOT_FRACTION: SlotFraction = {
  Breakfast: 0.25,
  Lunch: 0.35,
  Snack: 0.1,
  Dinner: 0.3,
};

// Validate an optional client-supplied meal split (lowercase slot keys, each a
// fraction 0–1 of daily calories, summing to ≈1). Returns a SlotFraction, or
// null when the input is absent/malformed so callers fall back to SLOT_FRACTION.
function parseMealSplit(raw: unknown): SlotFraction | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const b = Number(r.breakfast);
  const l = Number(r.lunch);
  const s = Number(r.snack);
  const d = Number(r.dinner);
  if ([b, l, s, d].some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return null;
  if (Math.abs(b + l + s + d - 1) > 0.02) return null;
  return { Breakfast: b, Lunch: l, Snack: s, Dinner: d };
}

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
  "Egg Curry & Rice",
  "Parotta & Egg Curry",
  "Egg Bhurji & Toast",
  "Egg Roll",
  "Idiyappam & Egg Curry",
  "Egg Roast & Appam",
  "Rice & Egg Curry",
  "Paratha & Egg Bhurji",
  "Bread Omelette",
]);

function dietMatches(
  mealName: string,
  mealDiet: string,
  requestedDiet: string,
): boolean {
  if (requestedDiet === "Non-Veg") return true;
  if (requestedDiet === "Vegan") return mealDiet === "Vegan";
  if (requestedDiet === "Eggetarian") {
    // Include Veg + Vegan + egg-only Non-Veg dishes; exclude all meat/fish
    if (mealDiet === "Non-Veg" && !EGG_DISHES.has(mealName)) return false;
    return true;
  }
  return mealDiet !== "Non-Veg"; // Veg: exclude all Non-Veg
}

function cultureMatches(
  mealCulture: string,
  requestedCulture: string,
): boolean {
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

interface MemberDayPlan {
  plan_date: string;
  member_name: string;
  meal_goal: string;
  breakfast: string;
  lunch: string;
  snack: string;
  dinner: string;
  breakfast_kcal: number;
  lunch_kcal: number;
  snack_kcal: number;
  dinner_kcal: number;
}

// Best-effort runtime tagging: COMPACT_MEALS has no goal field, so we infer a
// meal_goal from the dish name + calories. Order matters — the most specific
// categories (Infant/Toddler/Pregnancy) are checked before the broad ones.
function inferMealGoal(name: string, kcal: number): string {
  const n = name.toLowerCase();
  // Rule 1 — Infant: purées/porridges/mashes/cereals, very low calorie
  if (/(puree|purée|mash)/.test(n)) return "Infant";
  if (kcal < 200 && /(porridge|cereal|kheer|ragi)/.test(n)) return "Infant";
  // Rule 2 — Toddler: classic small-portion tiffin combos
  if (
    /(mini idli|tiffin|curd rice \+|pulao \+ raita|paratha \+ curd|apple slices)/.test(
      n,
    )
  )
    return "Toddler";
  // Rule 5 — Pregnancy: iron/folate-rich indicators
  if (/(ragi|moringa|dates|folic|iron-rich|pregnancy)/.test(n))
    return "Pregnancy";
  // Rule 6 — Diabetic-friendly: low-GI / whole-grain keywords
  if (
    /(brown rice|millet|jowar|bajra|low gi|low-gi|diabetic|bitter gourd|methi|oats)/.test(
      n,
    )
  )
    return "Diabetic-friendly";
  // Rule 3 — Fat-loss: lighter, high-protein dishes
  if (
    kcal < 400 &&
    /(grilled|chicken breast|quinoa|egg white|sprout|moong|paneer tikka|salad|soup|tikka)/.test(
      n,
    )
  )
    return "Fat-loss";
  // Rule 4 — Muscle-gain: calorie-dense protein heroes
  if (kcal > 500 && /(chicken|egg|fish|mutton|paneer|prawn)/.test(n))
    return "Muscle-gain";
  return "General";
}

// Does a meal fit a member's goal? General excludes baby food; Toddler also
// accepts Infant dishes; specific goals require an exact inferred match.
function mealMatchesGoal(m: MealEntry, goal: string): boolean {
  const g = inferMealGoal(m.name, m.kcal);
  if (goal === "General") return g !== "Infant" && g !== "Toddler";
  if (goal === "Toddler") return g === "Toddler" || g === "Infant";
  return g === goal;
}

// When a member's goal is unset/General we still try to do the right thing for
// the very young, derived from age. Explicit non-General goals always win.
function effectiveMealGoal(
  storedGoal: string | null | undefined,
  age: number | null | undefined,
): string {
  const g = (storedGoal ?? "").trim();
  if (g && g !== "General") return g;
  if (typeof age === "number") {
    if (age < 1) return "Infant";
    if (age <= 3) return "Toddler";
  }
  return "General";
}

// Build a per-member week. Pool is goal-filtered with safe fallbacks so a thin
// goal pool (e.g. Infant) never yields an empty slot.
// Date string (yyyy-MM-dd) for the d-th day of a plan, anchored to a caller-
// supplied LOCAL start date. Using the server's own `new Date()` made the first
// day land a day early for users ahead of UTC (e.g. UAE/UTC+4 generating just
// after local midnight), so that day fell outside the week the planner shows
// and the plan looked one day short. All math is in UTC off the given date.
function planDateFor(startDate: string | undefined, offset: number): string {
  const base = startDate ? new Date(`${startDate}T00:00:00Z`) : new Date();
  base.setUTCDate(base.getUTCDate() + offset);
  return base.toISOString().split("T")[0];
}

function buildMemberWeekPlan(
  memberName: string,
  goal: string,
  memberTdee: number,
  diet: string,
  culture: string,
  days: number,
  kitchenHeroes: Set<string> | null,
  savedMeals: { name: string; course: string; kcal: number; diet: string }[] = [],
  prioritizeSaved: boolean = true,
  slotFraction: SlotFraction = SLOT_FRACTION,
  startDate?: string,
): MemberDayPlan[] {
  const slots: ("Breakfast" | "Lunch" | "Snack" | "Dinner")[] = [
    "Breakfast",
    "Lunch",
    "Snack",
    "Dinner",
  ];
  const heroOK = (name: string): boolean =>
    !kitchenHeroes || recipeSatisfiesHeroes(name, [], kitchenHeroes);
  const isBabyGoal = goal === "Infant" || goal === "Toddler";

  const poolBySlot: Record<string, MealEntry[]> = {};
  // Favourites that fit this member's slot, diet and (for the very young) goal.
  // Saved recipes are the user's own picks, so they're only goal-filtered for
  // infants/toddlers — where serving an adult dish would be unsafe.
  const savedBySlot: Record<string, { name: string; kcal: number }[]> = {
    Breakfast: [],
    Lunch: [],
    Snack: [],
    Dinner: [],
  };
  for (const slot of slots) {
    const base = COMPACT_MEALS.filter(
      (m) =>
        m.course === slot &&
        dietMatches(m.name, m.diet, diet) &&
        cultureMatches(m.culture, culture) &&
        heroOK(m.name),
    );
    const matching = base.filter((m) => mealMatchesGoal(m, goal));
    const adult = base.filter((m) => {
      const g = inferMealGoal(m.name, m.kcal);
      return g !== "Infant" && g !== "Toddler";
    });
    let pool: MealEntry[];
    if (matching.length >= 1) {
      pool = matching;
    } else if (isBabyGoal) {
      // Never serve an adult dish to an infant/toddler. If no age-safe meal
      // fits this slot under the requested diet+culture, relax ONLY culture
      // (keep diet + age-safety) so the slot still fills with an
      // age-appropriate dish. If even that is empty, leave the pool empty —
      // an empty slot is safer than feeding a baby adult food.
      pool = COMPACT_MEALS.filter(
        (m) =>
          m.course === slot &&
          dietMatches(m.name, m.diet, diet) &&
          heroOK(m.name) &&
          mealMatchesGoal(m, goal),
      ).sort((a, b) => a.kcal - b.kcal);
    } else {
      pool = adult.length ? adult : base;
    }
    poolBySlot[slot] = shuffle(pool);

    if (prioritizeSaved) {
      savedBySlot[slot] = shuffle(
        savedMeals.filter(
          (s) =>
            s.course === slot &&
            dietMatches(s.name, s.diet, diet) &&
            heroOK(s.name) &&
            (!isBabyGoal ||
              mealMatchesGoal({ name: s.name, kcal: s.kcal } as MealEntry, goal)),
        ),
      ).map((s) => ({ name: s.name, kcal: s.kcal }));
    }
  }

  const usedPerSlot: Record<string, Set<string>> = {
    Breakfast: new Set(),
    Lunch: new Set(),
    Snack: new Set(),
    Dinner: new Set(),
  };

  const plans: MemberDayPlan[] = [];
  for (let d = 0; d < days; d++) {
    const dateStr = planDateFor(startDate, d);
    const row: MemberDayPlan = {
      plan_date: dateStr,
      member_name: memberName,
      meal_goal: goal,
      breakfast: "",
      lunch: "",
      snack: "",
      dinner: "",
      breakfast_kcal: 0,
      lunch_kcal: 0,
      snack_kcal: 0,
      dinner_kcal: 0,
    };
    for (const slot of slots) {
      const target = memberTdee * slotFraction[slot];
      const key = slot.toLowerCase() as "breakfast" | "lunch" | "snack" | "dinner";

      // Favourites first: pick the closest-calorie saved meal not yet used.
      if (prioritizeSaved) {
        const savedAvail = savedBySlot[slot].filter(
          (s) => !usedPerSlot[slot].has(s.name),
        );
        if (savedAvail.length > 0) {
          const best = savedAvail.reduce((prev, cur) =>
            Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target)
              ? cur
              : prev,
          );
          usedPerSlot[slot].add(best.name);
          row[key] = best.name;
          row[`${key}_kcal`] = best.kcal;
          continue;
        }
      }

      // Otherwise fall back to the catalog pool.
      const avail = poolBySlot[slot].filter(
        (m) => !usedPerSlot[slot].has(m.name),
      );
      const candidates = (avail.length ? avail : poolBySlot[slot]).slice(0, 6);
      if (candidates.length === 0) continue;
      const chosen = candidates.reduce((prev, cur) =>
        Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target) ? cur : prev,
      );
      usedPerSlot[slot].add(chosen.name);
      row[key] = chosen.name;
      row[`${key}_kcal`] = chosen.kcal;
    }
    plans.push(row);
  }
  return plans;
}

function buildWeekPlan(
  diet: string,
  culture: string,
  familyTdee: number,
  householdSize: number,
  savedMeals: { name: string; course: string; kcal: number; diet: string }[],
  prioritizeSaved: boolean = true,
  days: number = 7,
  kitchenHeroes: Set<string> | null = null,
  slotFraction: SlotFraction = SLOT_FRACTION,
  startDate?: string,
): DayPlan[] {
  const slots: ("Breakfast" | "Lunch" | "Snack" | "Dinner")[] = [
    "Breakfast",
    "Lunch",
    "Snack",
    "Dinner",
  ];

  const usedPerSlot: Record<string, Set<string>> = {
    Breakfast: new Set(),
    Lunch: new Set(),
    Snack: new Set(),
    Dinner: new Set(),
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
  // Favourites are fetched without a diet pre-filter so per-member plans can
  // use them under any diet, so we diet-filter here for the family plan. Hero
  // availability also gates saved chicken recipes when there's no chicken.
  const filteredSaved = savedMeals.filter(
    (s) => dietMatches(s.name, s.diet, diet) && heroOK(s.name),
  );

  const poolBySlot: Record<string, MealEntry[]> = {};
  const savedBySlot: Record<string, typeof savedMeals> = {
    Breakfast: [],
    Lunch: [],
    Snack: [],
    Dinner: [],
  };

  for (const slot of slots) {
    if (prioritizeSaved) {
      poolBySlot[slot] = shuffle(baseBySlot[slot]);
      savedBySlot[slot] = shuffle(
        filteredSaved.filter((s) => s.course === slot),
      );
    } else {
      const savedAsEntries: MealEntry[] = filteredSaved
        .filter((s) => s.course === slot)
        .map((s) => ({
          name: s.name,
          culture,
          course: slot as MealEntry["course"],
          diet: (s.diet as MealEntry["diet"]) ?? "Veg", // already diet-filtered upstream
          kcal: s.kcal,
        }));
      poolBySlot[slot] = shuffle([...baseBySlot[slot], ...savedAsEntries]);
    }
  }

  const plans: DayPlan[] = [];

  for (let d = 0; d < days; d++) {
    const dateStr = planDateFor(startDate, d);
    const dayPlan: Partial<DayPlan> = { plan_date: dateStr };

    for (const slot of slots) {
      const target = perPersonTdee * slotFraction[slot];
      let chosen: string | null = null;

      if (prioritizeSaved) {
        const savedCandidates = savedBySlot[slot].filter(
          (s) => !usedPerSlot[slot].has(s.name),
        );
        if (savedCandidates.length > 0) {
          const best = savedCandidates.reduce((prev, cur) =>
            Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target)
              ? cur
              : prev,
          );
          chosen = best.name;
        }
      }

      if (!chosen) {
        const pool = poolBySlot[slot].filter(
          (m) => !usedPerSlot[slot].has(m.name),
        );
        if (pool.length > 0) {
          const candidates = pool.slice(0, 4);
          const best = candidates.reduce((prev, cur) =>
            Math.abs(cur.kcal - target) < Math.abs(prev.kcal - target)
              ? cur
              : prev,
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
      category = "All",
      prefer_saved = true,
      days: daysRaw,
      members: memberOverridesRaw,
      meal_split: mealSplitRaw,
      start_date: startDateRaw,
    } = req.body as {
      diet?: string;
      culture?: string;
      // Local start date (yyyy-MM-dd) the client wants the plan to begin on —
      // the first day of the week the planner is showing. Anchoring to this
      // avoids the server's UTC "today" landing the plan a day off for users
      // ahead of UTC. Falls back to the server's today when absent.
      start_date?: string;
      // Family-level health goal ("All" | "Diabetic-friendly" | "Fat-loss" |
      // "Muscle-gain" | "Pregnancy"). Applied to all adults unless a per-member
      // override or age-safety rule (Infant/Toddler) takes precedence.
      category?: string;
      prefer_saved?: boolean;
      days?: number;
      // Per-slot calorie split (fractions summing to ≈1) the user set in the UI.
      // When valid it replaces SLOT_FRACTION so meals are selected against the
      // same per-slot targets the planner displays.
      meal_split?: Record<string, number>;
      // Per-individual mode: each entry overrides one member's diet/culture/goal.
      // Matched to household_members by stable `id` (preferred); falls back to
      // case-insensitive trimmed name when no id is supplied.
      members?: Array<{
        id?: string;
        name?: string;
        diet?: string;
        culture?: string;
        goal?: string;
      }>;
    };

    // Index per-member overrides. `id` is the authoritative key so that two
    // household members sharing a name can still be configured independently;
    // name is kept as a fallback for resilience.
    const overridesById = new Map<
      string,
      { diet?: string; culture?: string; goal?: string }
    >();
    const overridesByName = new Map<
      string,
      { diet?: string; culture?: string; goal?: string }
    >();
    if (Array.isArray(memberOverridesRaw)) {
      for (const o of memberOverridesRaw) {
        const value = { diet: o?.diet, culture: o?.culture, goal: o?.goal };
        const idKey = (o?.id ?? "").toString().trim();
        if (idKey) overridesById.set(idKey, value);
        const nameKey = (o?.name ?? "").trim().toLowerCase();
        if (nameKey && !overridesByName.has(nameKey)) {
          overridesByName.set(nameKey, value);
        }
      }
    }

    const daysNum = Number(daysRaw);
    const days = Number.isFinite(daysNum)
      ? Math.min(7, Math.max(1, Math.round(daysNum)))
      : 7;

    // Only accept a well-formed yyyy-MM-dd; otherwise fall back to server today.
    const startDate =
      typeof startDateRaw === "string" && /^\d{4}-\d{2}-\d{2}$/.test(startDateRaw)
        ? startDateRaw
        : undefined;

    const db = supabaseForUser(req.accessToken!);

    const { data: members } = await db
      .from("household_members")
      .select(
        "id,name,age,gender,weight_kg,height_cm,health_goal,meal_goal,health_conditions",
      )
      // Match the ordering of GET /household-members so per-member override
      // ids (sent by the per-person UI) line up with this roster.
      .order("created_at", { ascending: true });

    const familyTdee = calcFamilyTDEE((members ?? []) as HouseholdMemberTDEE[]);
    const householdSize = (members ?? []).length || 1;

    // Fetch saved + community recipes. prefer_saved controls priority, not
    // inclusion. We attach each meal's diet and DON'T pre-filter by the family
    // diet here — per-member plans may use a different diet, so diet filtering
    // happens downstream in buildWeekPlan/buildMemberWeekPlan per requested diet.
    let savedMeals: { name: string; course: string; kcal: number; diet: string }[] =
      [];
    // Condiment/prep recipes are never meals — a marinade, spice powder or
    // paste must not be planned as someone's lunch (observed: "Lemon Pepper
    // Chicken Marinade" and "Homemade Sambar Masala Powder" served as member
    // dishes at a fake 480 kcal fallback).
    const NON_MEAL_RE =
      /\b(marinade|masala powder|chutney powder|spice (mix|blend|powder)|seasoning|podi|premix|essence|concentrate|gunpowder|pickle)\b/i;
    const PASTE_END_RE = /\bpaste\b\s*(recipe)?\s*$/i;
    const isNonMealName = (n: string | null | undefined): boolean => {
      const s = (n ?? "").trim();
      return NON_MEAL_RE.test(s) || PASTE_END_RE.test(s);
    };
    const COURSE_MAP: Record<string, string> = {
      Breakfast: "Breakfast",
      "Indian Breakfast": "Breakfast",
      "South Indian Breakfast": "Breakfast",
      "North Indian Breakfast": "Breakfast",
      Lunch: "Lunch",
      "Main Course": "Lunch",
      Dinner: "Dinner",
      Snack: "Snack",
      Appetizer: "Snack",
      "Side Dish": "Snack",
    };

    try {
      const { data: savedIds } = await db
        .from("saved_recipes")
        .select("recipe_id");
      const ids = (savedIds ?? []).map(
        (r: { recipe_id: string }) => r.recipe_id,
      );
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
            // Marinades / spice powders / pastes are prep, not meals.
            if (isNonMealName(r.name as string)) return false;
            const mappedCourse = COURSE_MAP[r.course ?? ""];
            if (!mappedCourse) return false;
            return true;
          })
          .map((r) => {
            const dts = (r.diet_types as string[]) ?? [];
            const mealDiet = dts.includes("Vegan")
              ? "Vegan"
              : dts.includes("Non-Veg")
                ? "Non-Veg"
                : "Veg";
            return {
              name: r.name as string,
              course: COURSE_MAP[r.course ?? ""] ?? "Lunch",
              kcal: ((r.nutrition as { cal?: number }) ?? {}).cal ?? 400,
              diet: mealDiet,
            };
          });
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
          Breakfast: 250,
          Lunch: 480,
          Snack: 150,
          Dinner: 380,
          "Indian Breakfast": 250,
          "South Indian Breakfast": 250,
          "Main Course": 480,
        };
        for (const cr of communityRecipes) {
          // Desserts (course "Dessert", "Cakes & Bakes", etc.) must never be
          // planned into Breakfast/Lunch/Dinner/Snack. Without this guard an
          // unrecognized course silently falls back to "Lunch" below, which is
          // how dessert recipes ended up served as a main lunch dish.
          if (isDessertCourse(cr.course as string)) continue;
          // Marinades / spice powders / pastes are prep, not meals.
          if (isNonMealName(cr.title as string)) continue;
          const course =
            COURSE_FALLBACK_KCAL[(cr.course as string) ?? "Lunch"] !== undefined
              ? (cr.course as string)
              : "Lunch";
          const crDietRaw = (cr.diet as string) ?? "Veg";
          const crDiet =
            crDietRaw === "Vegan"
              ? "Vegan"
              : crDietRaw === "Non-Veg"
                ? "Non-Veg"
                : "Veg";
          savedMeals.push({
            name: cr.title as string,
            course: ["Breakfast", "Lunch", "Snack", "Dinner"].includes(course)
              ? course
              : "Lunch",
            kcal: COURSE_FALLBACK_KCAL[course] ?? 400,
            diet: crDiet,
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

    // Honor the user's on-screen meal split; fall back to the default when the
    // client sends nothing valid.
    const slotFraction = parseMealSplit(mealSplitRaw) ?? SLOT_FRACTION;

    const plans = buildWeekPlan(
      diet,
      culture,
      familyTdee,
      householdSize,
      savedMeals,
      prefer_saved,
      days,
      kitchenHeroes,
      slotFraction,
      startDate,
    );

    // Only send kcal for novel meals not already in COMPACT_MEALS.
    // Frontend uses MEAL_DB (mirrors COMPACT_MEALS) for standard meals,
    // so overriding those values risks propagating bad DB data into the UI.
    const compactNames = new Set(COMPACT_MEALS.map((m) => m.name));
    const mealKcalMap: Record<string, number> = {};
    for (const sm of savedMeals) {
      if (!compactNames.has(sm.name)) mealKcalMap[sm.name] = sm.kcal;
    }

    // ── Per-member plans ──────────────────────────────────────────────
    // Build one plan per household member (goal-aware), persist into
    // member_meal_plans, and return them so the planner can show a
    // per-member breakdown. The family `plans` above stay untouched as the
    // backward-compatible single-meal view (meal_plans table).
    const memberList = (members ?? []) as Array<{
      id?: string | null;
      name?: string | null;
      age?: number | null;
      gender?: string | null;
      weight_kg?: number | null;
      height_cm?: number | null;
      health_goal?: string | null;
      meal_goal?: string | null;
      health_conditions?: string[] | null;
    }>;

    // Family/per-member health goals are the GEN_CATEGORIES values, which map
    // 1:1 onto the inferMealGoal categories. "All"/"General"/empty mean "no
    // explicit goal" so age-safety or the stored goal can take over.
    const normalizeGoal = (g: string | null | undefined): string | null => {
      const v = (g ?? "").trim();
      if (!v || v === "All" || v === "General") return null;
      return v;
    };

    const memberPlans: MemberDayPlan[] = [];
    const usedMemberNames = new Set<string>();
    memberList.forEach((m, i) => {
      let memberName = (m.name ?? "").trim() || `Member ${i + 1}`;
      // The member_meal_plans unique key is (user_id, plan_date, member_name),
      // so two members sharing a name would collide and lose rows on insert.
      // Disambiguate duplicates with a numeric suffix.
      if (usedMemberNames.has(memberName)) {
        let n = 2;
        while (usedMemberNames.has(`${memberName} ${n}`)) n += 1;
        memberName = `${memberName} ${n}`;
      }
      usedMemberNames.add(memberName);

      // Per-individual override, matched by stable id first (so duplicate-named
      // members stay independent), falling back to name.
      const idKey = (m.id ?? "").toString().trim();
      const override =
        (idKey ? overridesById.get(idKey) : undefined) ??
        overridesByName.get((m.name ?? "").trim().toLowerCase());
      const memberDiet = override?.diet || diet;
      const memberCulture = override?.culture || culture;

      // Goal precedence: age-safety (Infant/Toddler) always wins so the very
      // young never get an adult plan; then a per-person override; then the
      // family-level category; finally the member's stored goal / General.
      // Age-safety is derived PURELY from age here (not via effectiveMealGoal)
      // so a baby with a stored adult goal (e.g. "Fat-loss") or an adult
      // override can't bypass it.
      const memberAge = m.age ?? null;
      const ageBabyGoal: string | null =
        typeof memberAge === "number"
          ? memberAge < 1
            ? "Infant"
            : memberAge <= 3
              ? "Toddler"
              : null
          : null;
      let goal: string;
      if (ageBabyGoal) {
        goal = ageBabyGoal;
      } else {
        goal =
          normalizeGoal(override?.goal) ??
          normalizeGoal(category) ??
          effectiveMealGoal(m.meal_goal, memberAge);
      }

      const memberTdee = calculateMemberTDEE(m as HouseholdMemberTDEE);
      memberPlans.push(
        ...buildMemberWeekPlan(
          memberName,
          goal,
          memberTdee,
          memberDiet,
          memberCulture,
          days,
          kitchenHeroes,
          savedMeals,
          prefer_saved,
          slotFraction,
          startDate,
        ),
      );
    });

    if (memberPlans.length > 0 && plans.length > 0) {
      const fromDate = plans[0].plan_date;
      // Clear the full 7-day window the planner reads back (week_start..+6),
      // not just the generated days — otherwise a shorter regenerate leaves
      // stale per-member rows that resurface on reload.
      // UTC-safe (matches planDateFor): a local getDate/setDate here drifted a
      // day for users behind UTC, leaving the 7th day's stale rows uncleared.
      const toDate = planDateFor(fromDate, 6);
      try {
        // Replace the visible range so a shorter regenerate doesn't leave
        // stale per-member rows hanging around (mirrors the family clear_range).
        await db
          .from("member_meal_plans")
          .delete()
          .eq("user_id", req.userId!)
          .gte("plan_date", fromDate)
          .lte("plan_date", toDate);
        const insertRows = memberPlans.map((r) => ({
          user_id: req.userId!,
          plan_date: r.plan_date,
          member_name: r.member_name,
          meal_goal: r.meal_goal,
          breakfast: r.breakfast,
          lunch: r.lunch,
          snack: r.snack,
          dinner: r.dinner,
          breakfast_kcal: r.breakfast_kcal,
          lunch_kcal: r.lunch_kcal,
          snack_kcal: r.snack_kcal,
          dinner_kcal: r.dinner_kcal,
        }));
        await db.from("member_meal_plans").insert(insertRows);
      } catch {
        // Non-fatal — per-member view simply falls back to the family plan.
      }
    }

    res.json({
      plans,
      family_tdee: familyTdee,
      household_size: householdSize,
      member_count: (members ?? []).length,
      meal_kcal_map: mealKcalMap,
      member_plans: memberPlans,
    });
  },
);

/**
 * GET /api/member-meal-plans?week_start=YYYY-MM-DD
 * Return persisted per-member meal plans for the 7-day window starting at
 * week_start. Used by the planner to render the per-member breakdown after
 * reload. Falls back to the family meal_plans view when no rows exist.
 */
router.get(
  "/member-meal-plans",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const weekStart = String(req.query.week_start ?? "");
    const db = supabaseForUser(req.accessToken!);
    let q = db
      .from("member_meal_plans")
      .select("*")
      .order("plan_date", { ascending: true });
    if (weekStart && /^\d{4}-\d{2}-\d{2}$/.test(weekStart)) {
      // UTC-safe window end (matches planDateFor / the insert dates).
      q = q.gte("plan_date", weekStart).lte("plan_date", planDateFor(weekStart, 6));
    }
    const { data, error } = await q;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json({ member_plans: data ?? [] });
  },
);

export default router;
