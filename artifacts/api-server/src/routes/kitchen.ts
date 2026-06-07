import { Router, type IRouter } from "express";
import { supabaseForUser } from "../lib/supabase";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";

const router: IRouter = Router();

// ── 100+ standard Indian kitchen provisions (no brand names) ─────────────────
const STANDARD_PROVISIONS: {
  name: string;
  category: string;
  qty: number;
  qty_unit: string;
  cat_emoji: string;
}[] = [
  // Grains & Rice
  { name: "Basmati Rice", category: "Grains & Rice", qty: 5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Sona Masuri Rice", category: "Grains & Rice", qty: 5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Idli Rice", category: "Grains & Rice", qty: 2, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Wheat Flour (Atta)", category: "Grains & Rice", qty: 5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Maida", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Besan (Gram Flour)", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Ragi Flour", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Semolina (Rava)", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Poha (Flattened Rice)", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Rice Flour", category: "Grains & Rice", qty: 0.5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Jowar Flour", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Bajra Flour", category: "Grains & Rice", qty: 1, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Cornmeal (Makki Atta)", category: "Grains & Rice", qty: 0.5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Sabudana (Sago)", category: "Grains & Rice", qty: 0.5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Oats", category: "Grains & Rice", qty: 0.5, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Vermicelli (Seviyan)", category: "Grains & Rice", qty: 0.5, qty_unit: "kg", cat_emoji: "🌾" },

  // Dals & Pulses
  { name: "Toor Dal", category: "Dals & Pulses", qty: 1, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Moong Dal (Split)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Moong Dal (Whole)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Urad Dal (Split)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Urad Dal (Whole)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Chana Dal", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Masoor Dal (Red Lentil)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Rajma (Kidney Beans)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Chickpeas (Kabuli Chana)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Black Chickpeas (Kala Chana)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Lobia (Black-eyed Peas)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Dried Green Peas", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Moth Beans (Matki)", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },
  { name: "Soya Chunks", category: "Dals & Pulses", qty: 0.5, qty_unit: "kg", cat_emoji: "🫘" },

  // Spices & Masalas
  { name: "Cumin Seeds (Jeera)", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Mustard Seeds (Rai)", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Fenugreek Seeds (Methi)", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Coriander Seeds (Dhania)", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Fennel Seeds (Saunf)", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Carom Seeds (Ajwain)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Black Pepper (Kali Mirch)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Cloves (Laung)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Cardamom (Elaichi)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Cinnamon (Dalchini)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Bay Leaves (Tej Patta)", category: "Spices & Masalas", qty: 0.02, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Dried Red Chilli", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Turmeric Powder", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Red Chilli Powder", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Coriander Powder", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Cumin Powder", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Garam Masala", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Chaat Masala", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Sambar Powder", category: "Spices & Masalas", qty: 0.1, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Rasam Powder", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Biryani Masala", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Amchur (Dry Mango Powder)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Hing (Asafoetida)", category: "Spices & Masalas", qty: 0.01, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Nutmeg (Jaiphal)", category: "Spices & Masalas", qty: 0.02, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Kasuri Methi (Dried Fenugreek)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Chhole Masala", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Pav Bhaji Masala", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Kitchen King Masala", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Star Anise (Chakri Phool)", category: "Spices & Masalas", qty: 0.02, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Poppy Seeds (Khus Khus)", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },

  // Oils & Ghee
  { name: "Refined Sunflower Oil", category: "Oils & Ghee", qty: 2, qty_unit: "L", cat_emoji: "🫙" },
  { name: "Groundnut Oil", category: "Oils & Ghee", qty: 1, qty_unit: "L", cat_emoji: "🫙" },
  { name: "Mustard Oil", category: "Oils & Ghee", qty: 1, qty_unit: "L", cat_emoji: "🫙" },
  { name: "Coconut Oil", category: "Oils & Ghee", qty: 0.5, qty_unit: "L", cat_emoji: "🫙" },
  { name: "Ghee", category: "Oils & Ghee", qty: 0.5, qty_unit: "kg", cat_emoji: "🫙" },
  { name: "Sesame Oil (Til Oil)", category: "Oils & Ghee", qty: 0.2, qty_unit: "L", cat_emoji: "🫙" },

  // Condiments & Sweeteners
  { name: "Tamarind", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Jaggery (Gud)", category: "Condiments", qty: 0.5, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Sugar", category: "Condiments", qty: 1, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Salt (Common)", category: "Condiments", qty: 1, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Rock Salt (Sendha Namak)", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Vinegar", category: "Condiments", qty: 0.2, qty_unit: "L", cat_emoji: "🧂" },
  { name: "Kokum (Dried)", category: "Condiments", qty: 0.05, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Dry Coconut (Copra)", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Coconut Milk Powder", category: "Condiments", qty: 0.1, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Tomato Puree", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Imli (Tamarind) Concentrate", category: "Condiments", qty: 0.1, qty_unit: "kg", cat_emoji: "🧂" },

  // Dry Fruits & Nuts
  { name: "Cashews (Kaju)", category: "Dry Fruits & Nuts", qty: 0.2, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Almonds (Badam)", category: "Dry Fruits & Nuts", qty: 0.2, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Peanuts (Moongfalli)", category: "Dry Fruits & Nuts", qty: 0.3, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Raisins (Kishmish)", category: "Dry Fruits & Nuts", qty: 0.1, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Walnuts (Akhrot)", category: "Dry Fruits & Nuts", qty: 0.1, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Pistachios (Pista)", category: "Dry Fruits & Nuts", qty: 0.1, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Dates (Khajoor)", category: "Dry Fruits & Nuts", qty: 0.2, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Chironji", category: "Dry Fruits & Nuts", qty: 0.05, qty_unit: "kg", cat_emoji: "🥜" },
  { name: "Flaxseeds (Alsi)", category: "Dry Fruits & Nuts", qty: 0.1, qty_unit: "kg", cat_emoji: "🥜" },

  // Baking & Miscellaneous
  { name: "Baking Soda", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Baking Powder", category: "Spices & Masalas", qty: 0.05, qty_unit: "kg", cat_emoji: "🌿" },
  { name: "Corn Flour", category: "Grains & Rice", qty: 0.2, qty_unit: "kg", cat_emoji: "🌾" },
  { name: "Eno Fruit Salt", category: "Condiments", qty: 0.05, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Vanilla Essence", category: "Condiments", qty: 0.05, qty_unit: "L", cat_emoji: "🧂" },

  // Beverages
  { name: "Black Tea (Chai Patti)", category: "Condiments", qty: 0.25, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Coffee Powder", category: "Condiments", qty: 0.1, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Cocoa Powder", category: "Condiments", qty: 0.1, qty_unit: "kg", cat_emoji: "🧂" },

  // Papad & Pickle
  { name: "Urad Papad", category: "Condiments", qty: 0.1, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Mango Pickle (Aam ka Achar)", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Mixed Vegetable Pickle", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
  { name: "Lemon Pickle", category: "Condiments", qty: 0.2, qty_unit: "kg", cat_emoji: "🧂" },
];

router.get(
  "/kitchen-items",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { category, search } = req.query as { category?: string; search?: string };
    const db = supabaseForUser(req.accessToken!);

    let query = db
      .from("kitchen_items")
      .select("*")
      .order("name", { ascending: true });

    if (category) {
      query = query.eq("category", category);
    }
    if (search) {
      query = query.ilike("name", `%${search}%`);
    }

    const { data, error } = await query;

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data || []);
  },
);

router.post(
  "/kitchen-items/seed-provisions",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);

    // Fetch existing items to avoid duplicates
    const { data: existing } = await db
      .from("kitchen_items")
      .select("name");

    const existingNames = new Set(
      (existing || []).map((i: { name: string }) => i.name.toLowerCase()),
    );

    const toInsert = STANDARD_PROVISIONS.filter(
      (p) => !existingNames.has(p.name.toLowerCase()),
    ).map((p) => ({
      user_id: req.userId!,
      name: p.name,
      category: p.category,
      qty: p.qty,
      qty_unit: p.qty_unit,
      unit: p.qty_unit,
      cat_emoji: p.cat_emoji,
    }));

    if (toInsert.length === 0) {
      res.json({ inserted: 0, skipped: STANDARD_PROVISIONS.length, message: "All standard provisions already in your kitchen." });
      return;
    }

    const { error } = await db.from("kitchen_items").insert(toInsert);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({
      inserted: toInsert.length,
      skipped: STANDARD_PROVISIONS.length - toInsert.length,
      message: `Added ${toInsert.length} standard provisions to your kitchen.`,
    });
  },
);

router.post(
  "/kitchen-items",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, category, brand, qty, qty_unit, unit, cat_emoji } = req.body;

    if (!name) {
      res.status(400).json({ error: "name is required" });
      return;
    }

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("kitchen_items")
      .insert({
        user_id: req.userId!,
        name,
        category,
        brand,
        qty: qty ?? 1,
        qty_unit: qty_unit ?? unit ?? "pcs",
        unit: unit ?? qty_unit ?? "pcs",
        cat_emoji,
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
  "/kitchen-items/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const { name, category, brand, qty, qty_unit, unit, cat_emoji } = req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("kitchen_items")
      .update({
        ...(name !== undefined && { name }),
        ...(category !== undefined && { category }),
        ...(brand !== undefined && { brand }),
        ...(qty !== undefined && { qty }),
        ...(qty_unit !== undefined && { qty_unit }),
        ...(unit !== undefined && { unit }),
        ...(cat_emoji !== undefined && { cat_emoji }),
      })
      .eq("id", id)
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json(data);
  },
);

router.delete(
  "/kitchen-items/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

    const db = supabaseForUser(req.accessToken!);
    const { error } = await db
      .from("kitchen_items")
      .delete()
      .eq("id", id);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    res.json({ success: true, message: "Deleted" });
  },
);

// Bulk add/restock — used by the in-app Shopping Assistant when the user
// finishes shopping. For each item: if a kitchen_items row with the same name
// exists, add to its quantity; otherwise insert a new row. Names are matched
// case-insensitively so "Toor Dal" and "toor dal" don't create duplicates.
router.post(
  "/kitchen/bulk-add",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { items } = req.body as {
      items?: Array<{
        name?: string;
        qty?: number;
        unit?: string;
        category?: string;
      }>;
    };

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: "items array is required" });
      return;
    }

    // Collapse duplicate names within the request so the same item passed twice
    // sums into a single qty instead of being processed (and double-counted) per
    // occurrence. First occurrence wins for unit/category.
    const aggregated = new Map<
      string,
      { name: string; qty: number; unit: string; category: string }
    >();
    for (const it of items) {
      const name = (it.name ?? "").trim();
      if (!name) continue;
      const qty = Number(it.qty) > 0 ? Number(it.qty) : 1;
      const key = name.toLowerCase();
      const prev = aggregated.get(key);
      if (prev) {
        prev.qty += qty;
      } else {
        aggregated.set(key, {
          name,
          qty,
          unit: (it.unit ?? "pcs").trim() || "pcs",
          category: it.category ?? "Other",
        });
      }
    }

    const db = supabaseForUser(req.accessToken!);
    const { data: existing } = await db
      .from("kitchen_items")
      .select("id,name,qty");

    const byName = new Map<string, { id: string; qty: number | null }>(
      (existing as Array<{ id: string; name: string; qty: number | null }> | null ?? []).map(
        (e) => [e.name.toLowerCase().trim(), { id: e.id, qty: e.qty }],
      ),
    );

    type InsertRow = {
      user_id: string;
      name: string;
      category: string;
      qty: number;
      qty_unit: string;
      unit: string;
    };
    const toInsert: InsertRow[] = [];
    let updated = 0;

    for (const it of aggregated.values()) {
      const hit = byName.get(it.name.toLowerCase());
      if (hit) {
        const { error } = await db
          .from("kitchen_items")
          .update({ qty: (Number(hit.qty) || 0) + it.qty })
          .eq("id", hit.id);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        updated += 1;
      } else {
        toInsert.push({
          user_id: req.userId!,
          name: it.name,
          category: it.category,
          qty: it.qty,
          qty_unit: it.unit,
          unit: it.unit,
        });
      }
    }

    if (toInsert.length > 0) {
      const { error } = await db.from("kitchen_items").insert(toInsert);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
    }

    res.json({ success: true, updated, inserted: toInsert.length });
  },
);

export default router;
