import { Router, type IRouter } from "express";
import { supabaseAdmin, supabaseForUser } from "../lib/supabase";
import {
  requireAuth,
  type AuthenticatedRequest,
} from "../middlewares/auth";

const router: IRouter = Router();

// ─── Country → ISO 3166-1 alpha-3 mapping ─────────────────────────────────────
const COUNTRY_CODES: Record<string, string> = {
  "India": "IND",
  "United States": "USA",
  "United States of America": "USA",
  "USA": "USA",
  "United Kingdom": "GBR",
  "UK": "GBR",
  "Canada": "CAN",
  "Australia": "AUS",
  "New Zealand": "NZL",
  "Singapore": "SGP",
  "Malaysia": "MYS",
  "UAE": "UAE",
  "United Arab Emirates": "UAE",
  "Saudi Arabia": "SAU",
  "Qatar": "QAT",
  "Bahrain": "BHR",
  "Kuwait": "KWT",
  "Oman": "OMN",
  "Germany": "DEU",
  "France": "FRA",
  "Netherlands": "NLD",
  "Sweden": "SWE",
  "Norway": "NOR",
  "Denmark": "DNK",
  "Switzerland": "CHE",
  "South Africa": "ZAF",
  "Kenya": "KEN",
  "Sri Lanka": "LKA",
  "Bangladesh": "BGD",
  "Pakistan": "PAK",
  "Nepal": "NPL",
  "Bhutan": "BTN",
  "Myanmar": "MMR",
  "Thailand": "THA",
  "Indonesia": "IDN",
  "Philippines": "PHL",
  "Japan": "JPN",
  "South Korea": "KOR",
  "China": "CHN",
  "Hong Kong": "HKG",
};

function getCountryCode(country?: string | null): string {
  if (!country) return "IND";
  const code = COUNTRY_CODES[country.trim()];
  if (code) return code;
  // Fallback: uppercase first 3 letters
  return country.trim().toUpperCase().slice(0, 3);
}

// ─── Generate unique member ID ─────────────────────────────────────────────────
async function generateMemberId(
  userId: string,
  registeredAt: Date,
  country: string,
): Promise<string> {
  const mm = String(registeredAt.getMonth() + 1).padStart(2, "0");
  const yy = String(registeredAt.getFullYear()).slice(2);
  const countryCode = getCountryCode(country);

  // Count profiles created before or at this user's registration (service role, bypasses RLS)
  const { count } = await supabaseAdmin
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .lte("created_at", registeredAt.toISOString());

  const seqNum = String((count ?? 0) < 1 ? 1 : count!).padStart(5, "0");
  return `${seqNum}-${mm}-${yy}-${countryCode}`;
}

// ─── GET /profile ──────────────────────────────────────────────────────────────
router.get(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("profiles")
      .select("*")
      .eq("id", req.userId!)
      .single();

    // Also fetch auth user to get user_metadata (member_id, country)
    const { data: { user: authUser } } = await supabaseAdmin.auth.admin.getUserById(req.userId!);
    const meta = authUser?.user_metadata ?? {};

    if (error) {
      if (error.code === "PGRST116") {
        // Profile row doesn't exist yet — return minimal profile
        const profile = {
          id: req.userId!,
          name: authUser?.user_metadata?.name || authUser?.user_metadata?.full_name || null,
          email: authUser?.email || null,
          phone: null,
          household_size: 1,
          food_culture: "South Indian",
          member_id: meta.member_id ?? null,
          country: meta.country ?? "India",
          state: meta.state ?? null,
        };
        res.json(profile);
        return;
      }
      res.status(500).json({ error: error.message });
      return;
    }

    // Generate member_id if not yet assigned
    let memberId: string = meta.member_id ?? "";
    const country: string = meta.country ?? data.country ?? "India";
    const state: string | null = meta.state ?? null;

    if (!memberId) {
      const registeredAt = new Date(data.created_at ?? authUser?.created_at ?? new Date());
      memberId = await generateMemberId(req.userId!, registeredAt, country);

      // Persist to auth user_metadata so it never changes
      await supabaseAdmin.auth.admin.updateUserById(req.userId!, {
        user_metadata: { ...meta, member_id: memberId, country },
      });
    }

    res.json({ ...data, member_id: memberId, country, state });
  },
);

// ─── PUT /profile ──────────────────────────────────────────────────────────────
router.put(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const { name, email, phone, household_size, food_culture, country, state } = req.body;

    const db = supabaseForUser(req.accessToken!);
    const { data, error } = await db
      .from("profiles")
      .upsert(
        {
          id: req.userId!,
          ...(name !== undefined && { name }),
          ...(email !== undefined && { email }),
          ...(phone !== undefined && { phone }),
          ...(household_size !== undefined && { household_size }),
          ...(food_culture !== undefined && { food_culture }),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" },
      )
      .select()
      .single();

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Update country + potentially regenerate member_id if country changed
    const { data: { user: authUser } } = await supabaseAdmin.auth.admin.getUserById(req.userId!);
    const meta = authUser?.user_metadata ?? {};
    const currentCountry = meta.country ?? "India";
    const newCountry = country ?? currentCountry;

    const updates: Record<string, string> = { country: newCountry };
    // Always reset state when the country changes — a state only makes sense
    // in the context of its country, so persisting a stale value would be
    // misleading (e.g. "Karnataka" while country = UAE).
    const newState: string | null =
      state !== undefined ? (state || null)
      : (country && country !== currentCountry) ? null
      : (meta.state ?? null);
    if (newState !== null) updates.state = newState;

    if (country && country !== currentCountry) {
      // Country changed → regenerate member_id with new country code
      const registeredAt = new Date(data.created_at ?? authUser?.created_at ?? new Date());
      const newMemberId = await generateMemberId(req.userId!, registeredAt, newCountry);
      updates.member_id = newMemberId;
    }

    // When state is being cleared, also strip it from user_metadata.
    const newMeta: Record<string, unknown> = { ...meta, ...updates };
    if (newState === null) delete newMeta.state;

    await supabaseAdmin.auth.admin.updateUserById(req.userId!, {
      user_metadata: newMeta,
    });

    const memberId = updates.member_id ?? meta.member_id ?? "";
    res.json({ ...data, member_id: memberId, country: newCountry, state: newState });
  },
);

// ─── GET /home/stats ───────────────────────────────────────────────────────────
router.get(
  "/home/stats",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);

    const [kitchenRes, savedRes] = await Promise.all([
      db
        .from("kitchen_items")
        .select("id", { count: "exact", head: true }),
      db
        .from("saved_recipes")
        .select("id", { count: "exact", head: true }),
    ]);

    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const mealRes = await db
      .from("meal_plans")
      .select("id", { count: "exact", head: true })
      .gte("plan_date", weekStart.toISOString().split("T")[0])
      .lte("plan_date", weekEnd.toISOString().split("T")[0]);

    res.json({
      kitchen_items_count: kitchenRes.count ?? 0,
      meals_planned_this_week: mealRes.count ?? 0,
      saved_recipes_count: savedRes.count ?? 0,
    });
  },
);

export default router;
