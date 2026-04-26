import { Router, type IRouter } from "express";
import { supabaseAdmin } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const MEAL_INGREDIENTS: Record<string, { name: string; qty: number; unit: string }[]> = {
  "Idli & Sambar": [
    { name: "Idli Batter", qty: 0.5, unit: "kg" },
    { name: "Toor Dal", qty: 0.1, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Green Chilli", qty: 0.02, unit: "kg" },
  ],
  "Dosa & Chutney": [
    { name: "Dosa Batter", qty: 0.3, unit: "kg" },
    { name: "Coconut", qty: 0.25, unit: "pc" },
    { name: "Oil", qty: 0.02, unit: "L" },
  ],
  "Rice & Sambar & Rasam": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Toor Dal", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
    { name: "Tamarind", qty: 0.02, unit: "kg" },
  ],
  "Chapathi & Dal": [
    { name: "Atta", qty: 0.2, unit: "kg" },
    { name: "Moong Dal", qty: 0.1, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
  ],
  "Chicken Biryani & Raita": [
    { name: "Rice", qty: 0.3, unit: "kg" },
    { name: "Chicken", qty: 0.25, unit: "kg" },
    { name: "Curd", qty: 0.1, unit: "kg" },
    { name: "Onion", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
  ],
  "Paratha & Curd": [
    { name: "Atta", qty: 0.25, unit: "kg" },
    { name: "Curd", qty: 0.2, unit: "L" },
    { name: "Butter", qty: 0.02, unit: "kg" },
  ],
  "Poha": [
    { name: "Poha", qty: 0.15, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Potato", qty: 0.1, unit: "kg" },
    { name: "Peanuts", qty: 0.03, unit: "kg" },
  ],
  "Dal Tadka & Rice": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Toor Dal", qty: 0.15, unit: "kg" },
    { name: "Ghee", qty: 0.02, unit: "kg" },
    { name: "Cumin Seeds", qty: 0.005, unit: "kg" },
  ],
  "Rajma Chawal": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Rajma", qty: 0.15, unit: "kg" },
    { name: "Onion", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
  ],
  "Paneer Butter Masala & Roti": [
    { name: "Paneer", qty: 0.15, unit: "kg" },
    { name: "Atta", qty: 0.2, unit: "kg" },
    { name: "Tomato", qty: 0.2, unit: "kg" },
    { name: "Cream", qty: 0.05, unit: "L" },
    { name: "Butter", qty: 0.03, unit: "kg" },
  ],
  "Appam & Veg Stew": [
    { name: "Rice", qty: 0.2, unit: "kg" },
    { name: "Coconut Milk", qty: 0.2, unit: "L" },
    { name: "Potato", qty: 0.15, unit: "kg" },
    { name: "Carrot", qty: 0.1, unit: "kg" },
  ],
  "Rice & Fish Curry": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Fish", qty: 0.25, unit: "kg" },
    { name: "Coconut", qty: 0.25, unit: "pc" },
    { name: "Tomato", qty: 0.15, unit: "kg" },
  ],
  "Thepla & Curd": [
    { name: "Atta", qty: 0.2, unit: "kg" },
    { name: "Methi Leaves", qty: 0.1, unit: "kg" },
    { name: "Curd", qty: 0.15, unit: "L" },
    { name: "Oil", qty: 0.03, unit: "L" },
  ],
  "Dal Dhokli": [
    { name: "Toor Dal", qty: 0.15, unit: "kg" },
    { name: "Atta", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
    { name: "Ghee", qty: 0.02, unit: "kg" },
  ],
  "Macher Jhol & Rice": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Fish", qty: 0.25, unit: "kg" },
    { name: "Potato", qty: 0.15, unit: "kg" },
    { name: "Tomato", qty: 0.1, unit: "kg" },
    { name: "Mustard Oil", qty: 0.03, unit: "L" },
  ],
  "Luchi & Aloo Dum": [
    { name: "Maida", qty: 0.2, unit: "kg" },
    { name: "Potato", qty: 0.3, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Oil", qty: 0.1, unit: "L" },
  ],
  "Roti & Dal Makhani": [
    { name: "Atta", qty: 0.2, unit: "kg" },
    { name: "Urad Dal", qty: 0.15, unit: "kg" },
    { name: "Butter", qty: 0.03, unit: "kg" },
    { name: "Cream", qty: 0.05, unit: "L" },
  ],
  "Curd Rice": [
    { name: "Rice", qty: 0.25, unit: "kg" },
    { name: "Curd", qty: 0.2, unit: "L" },
    { name: "Mustard Seeds", qty: 0.005, unit: "kg" },
    { name: "Green Chilli", qty: 0.01, unit: "kg" },
  ],
  "Upma": [
    { name: "Rava", qty: 0.15, unit: "kg" },
    { name: "Onion", qty: 0.1, unit: "kg" },
    { name: "Green Chilli", qty: 0.01, unit: "kg" },
    { name: "Oil", qty: 0.02, unit: "L" },
  ],
  "Puttu & Kadala Curry": [
    { name: "Rice Flour", qty: 0.2, unit: "kg" },
    { name: "Coconut", qty: 0.1, unit: "pc" },
    { name: "Chickpea", qty: 0.15, unit: "kg" },
  ],
};

const INGREDIENT_CATEGORIES: Record<string, string> = {
  "Rice": "Grains & Rice",
  "Atta": "Grains & Rice",
  "Maida": "Grains & Rice",
  "Rava": "Grains & Rice",
  "Poha": "Grains & Rice",
  "Rice Flour": "Grains & Rice",
  "Idli Batter": "Grains & Rice",
  "Dosa Batter": "Grains & Rice",
  "Toor Dal": "Dals & Pulses",
  "Moong Dal": "Dals & Pulses",
  "Urad Dal": "Dals & Pulses",
  "Rajma": "Dals & Pulses",
  "Chickpea": "Dals & Pulses",
  "Chicken": "Eggs, Meat & Fish",
  "Fish": "Eggs, Meat & Fish",
  "Eggs": "Eggs, Meat & Fish",
  "Mutton": "Eggs, Meat & Fish",
  "Paneer": "Dairy & Paneer",
  "Curd": "Dairy & Paneer",
  "Milk": "Dairy & Paneer",
  "Butter": "Dairy & Paneer",
  "Cream": "Dairy & Paneer",
  "Coconut Milk": "Dairy & Paneer",
  "Onion": "Fresh Vegetables",
  "Tomato": "Fresh Vegetables",
  "Potato": "Fresh Vegetables",
  "Carrot": "Fresh Vegetables",
  "Green Chilli": "Fresh Vegetables",
  "Methi Leaves": "Fresh Vegetables",
  "Coconut": "Fresh Vegetables",
  "Oil": "Oils & Ghee",
  "Mustard Oil": "Oils & Ghee",
  "Ghee": "Oils & Ghee",
  "Tamarind": "Condiments",
  "Mustard Seeds": "Spices & Masalas",
  "Cumin Seeds": "Spices & Masalas",
  "Peanuts": "Dry Fruits & Nuts",
};

const router: IRouter = Router();

router.get(
  "/provision-lists",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { data, error } = await supabaseAdmin
      .from("provision_lists")
      .select("*")
      .eq("user_id", req.userId!)
      .order("created_at", { ascending: false });

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
  },
);

router.post(
  "/provision-lists",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { week_start } = req.body;

    if (!week_start) {
      res.status(400).json({ error: "week_start is required" });
      return;
    }

    const weekEnd = new Date(week_start);
    weekEnd.setDate(weekEnd.getDate() + 6);

    const { data: mealPlans, error: mealError } = await supabaseAdmin
      .from("meal_plans")
      .select("*")
      .eq("user_id", req.userId!)
      .gte("plan_date", week_start)
      .lte("plan_date", weekEnd.toISOString().split("T")[0]);

    if (mealError) {
      res.status(500).json({ error: mealError.message });
      return;
    }

    const ingredientMap: Record<string, { name: string; qty: number; unit: string; category: string }> = {};

    const GENERIC_STAPLES: { name: string; qty: number; unit: string }[] = [
      { name: "Rice", qty: 0.25, unit: "kg" },
      { name: "Oil", qty: 0.02, unit: "L" },
      { name: "Onion", qty: 0.1, unit: "kg" },
      { name: "Tomato", qty: 0.1, unit: "kg" },
    ];

    for (const plan of mealPlans || []) {
      const mealSlots = [plan.breakfast, plan.lunch, plan.snack, plan.dinner].filter(Boolean);
      for (const mealName of mealSlots) {
        if (!mealName) continue;
        const ingredients = MEAL_INGREDIENTS[mealName] ?? GENERIC_STAPLES;
        for (const ing of ingredients) {
          const key = ing.name.toLowerCase();
          if (ingredientMap[key]) {
            ingredientMap[key].qty += ing.qty;
          } else {
            ingredientMap[key] = {
              name: ing.name,
              qty: ing.qty,
              unit: ing.unit,
              category: INGREDIENT_CATEGORIES[ing.name] || "Other",
            };
          }
        }
      }
    }

    const { data: kitchenItems } = await supabaseAdmin
      .from("kitchen_items")
      .select("*")
      .eq("user_id", req.userId!);

    const kitchenMap: Record<string, { qty: number; unit: string }> = {};
    for (const item of kitchenItems || []) {
      kitchenMap[item.name.toLowerCase()] = { qty: item.qty ?? 0, unit: item.qty_unit ?? item.unit ?? "pcs" };
    }

    const items = Object.values(ingredientMap).map((ing) => {
      const have = kitchenMap[ing.name.toLowerCase()];
      const haveQty = have ? have.qty : 0;
      const toBuy = Math.max(0, ing.qty - haveQty);
      return {
        name: ing.name,
        category: ing.category,
        need_qty: Math.round(ing.qty * 100) / 100,
        have_qty: Math.round(haveQty * 100) / 100,
        to_buy: Math.round(toBuy * 100) / 100,
        unit: ing.unit,
        purchased: false,
      };
    });

    const { data, error } = await supabaseAdmin
      .from("provision_lists")
      .insert({
        user_id: req.userId!,
        week_start,
        items,
        status: "active",
      })
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.status(201).json(data);
  },
);

router.put(
  "/provision-lists/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { items, status } = req.body;

    const { data, error } = await supabaseAdmin
      .from("provision_lists")
      .update({ items, status, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", req.userId!)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  },
);

export default router;
