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
    const { name, email, phone, household_size, food_culture, country, state, monthly_budget } = req.body;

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

    // Optional monthly budget — stored in user_metadata so we don't need a
    // new column. A null/0 value clears it.
    if (monthly_budget !== undefined) {
      const n = Number(monthly_budget);
      if (Number.isFinite(n) && n > 0) {
        newMeta.monthly_budget = n;
      } else {
        delete newMeta.monthly_budget;
      }
    }

    await supabaseAdmin.auth.admin.updateUserById(req.userId!, {
      user_metadata: newMeta,
    });

    const memberId = updates.member_id ?? meta.member_id ?? "";
    res.json({ ...data, member_id: memberId, country: newCountry, state: newState });
  },
);

// ─── GET /home/stats ───────────────────────────────────────────────────────────
// Returns engagement counters plus a computed 5-level progression:
//   L1 — just using the app (always)
//   L2 — uploaded at least 5 kitchen provisions
//   L3 — recorded provision costs (>=5 price_book entries OR >=1 receipt scan)
//   L4 — planned a full week of meals (>=7 meal_plans rows this week)
//   L5 — set a monthly grocery budget (user_metadata.monthly_budget > 0)
router.get(
  "/home/stats",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const db = supabaseForUser(req.accessToken!);

    const today = new Date();
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - today.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);

    const [kitchenRes, savedRes, mealRes, receiptsRes, priceBookRes, authRes] =
      await Promise.all([
        db.from("kitchen_items").select("id", { count: "exact", head: true }),
        db.from("saved_recipes").select("id", { count: "exact", head: true }),
        db
          .from("meal_plans")
          .select("id", { count: "exact", head: true })
          .gte("plan_date", weekStart.toISOString().split("T")[0])
          .lte("plan_date", weekEnd.toISOString().split("T")[0]),
        db.from("receipt_scans").select("id", { count: "exact", head: true }),
        db.from("price_book").select("id", { count: "exact", head: true }),
        supabaseAdmin.auth.admin.getUserById(req.userId!),
      ]);

    const kitchen_items_count = kitchenRes.count ?? 0;
    const meals_planned_this_week = mealRes.count ?? 0;
    const saved_recipes_count = savedRes.count ?? 0;
    const receipts_count = receiptsRes.count ?? 0;
    const price_book_count = priceBookRes.count ?? 0;

    const meta = authRes.data?.user?.user_metadata ?? {};
    const monthly_budget =
      typeof meta.monthly_budget === "number" && meta.monthly_budget > 0
        ? (meta.monthly_budget as number)
        : null;
    const budget_set = monthly_budget !== null;

    // Compute live level from current data, then carry forward the
    // high-watermark stored in user_metadata so users never "drop" a level
    // (e.g. after a week rollover when meals_planned_this_week resets).
    let computed = 1;
    if (kitchen_items_count >= 5) computed = 2;
    if (computed === 2 && (price_book_count >= 5 || receipts_count >= 1)) computed = 3;
    if (computed === 3 && meals_planned_this_week >= 7) computed = 4;
    if (computed === 4 && budget_set) computed = 5;

    const storedMax =
      typeof meta.max_engagement_level === "number" ? meta.max_engagement_level : 1;
    const level = Math.max(1, Math.min(5, Math.max(computed, storedMax)));

    if (computed > storedMax) {
      await supabaseAdmin.auth.admin.updateUserById(req.userId!, {
        user_metadata: { ...meta, max_engagement_level: computed },
      });
    }

    let next_level_hint: string | null = null;
    if (level === 1) {
      const left = Math.max(0, 5 - kitchen_items_count);
      next_level_hint = `Add ${left} more kitchen item${left === 1 ? "" : "s"} to reach Level 2.`;
    } else if (level === 2) {
      next_level_hint =
        "Scan a receipt or add 5 items to your price book to reach Level 3.";
    } else if (level === 3) {
      const left = Math.max(0, 7 - meals_planned_this_week);
      next_level_hint = `Plan ${left} more meal${left === 1 ? "" : "s"} this week to reach Level 4.`;
    } else if (level === 4) {
      next_level_hint = "Set your monthly grocery budget to unlock Level 5 auto-planning.";
    }

    res.json({
      kitchen_items_count,
      meals_planned_this_week,
      saved_recipes_count,
      receipts_count,
      price_book_count,
      budget_set,
      monthly_budget,
      level,
      next_level_hint,
    });
  },
);

/**
 * DELETE /api/profile  — permanently delete the signed-in user's account.
 *
 * Required by the Apple App Store and Google Play "account deletion" policies:
 * any app that lets users create an account must offer an in-app way to delete
 * it along with their data. Every user-scoped table references auth.users(id)
 * ON DELETE CASCADE, so removing the auth user wipes all their rows (profile,
 * household members, kitchen items, meal plans, receipts, price book, etc.).
 * Passkey credentials live outside Postgres, so we best-effort clear those too.
 */
router.delete(
  "/profile",
  requireAuth,
  async (req: AuthenticatedRequest, res): Promise<void> => {
    const userId = req.userId!;

    // Best-effort: remove WebAuthn credentials (stored outside Postgres).
    try {
      const { getUserCredentials, deleteCredential } = await import(
        "../lib/passkeyStore"
      );
      const creds = await getUserCredentials(userId);
      await Promise.all(
        creds.map((c) => deleteCredential(c.id, userId).catch(() => {})),
      );
    } catch {
      // passkey store unavailable — continue; account deletion is what matters.
    }

    // Delete the auth user; ON DELETE CASCADE removes all user-owned rows.
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) {
      res
        .status(500)
        .json({ error: error.message || "Failed to delete account" });
      return;
    }

    res.json({ success: true });
  },
);

export default router;
