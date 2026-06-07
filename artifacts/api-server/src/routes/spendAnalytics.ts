import { Router, type IRouter, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";

const router: IRouter = Router();

// ─── helpers ──────────────────────────────────────────────────────────────────

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function currentMonthStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Mirrors the frontend `currencyForCountry` mapping in
// kitchen-master/src/lib/region.ts so the display currency stays in sync with
// the account country (the same country used in the member-id). No FX
// conversion is applied — amounts are summed in whatever currency they were
// recorded; this only decides which symbol/label the client should render.
function currencyForCountry(country: string | null | undefined): string {
  const c = (country ?? "").trim();
  if (
    c === "United Arab Emirates" || c === "UAE" || c === "Saudi Arabia" ||
    c === "Qatar" || c === "Bahrain" || c === "Kuwait" || c === "Oman"
  ) {
    return "AED";
  }
  if (c === "United States") return "USD";
  return "INR";
}

const CATEGORY_EMOJI: Record<string, string> = {
  "Grains & Cereals": "🌾",
  "Pulses & Legumes": "🫘",
  "Vegetables": "🥦",
  "Fruits": "🍎",
  "Dairy & Eggs": "🥛",
  "Meat & Seafood": "🍗",
  "Oils & Fats": "🫙",
  "Spices & Condiments": "🌿",
  "Beverages": "🥤",
  "Snacks & Packaged Food": "🍿",
  "Cleaning & Hygiene": "🧼",
  "Electronics": "🔌",
  "Clothing": "👕",
  "Household": "🏠",
  "Other": "🛒",
};

function emojiFor(category: string): string {
  return CATEGORY_EMOJI[category] ?? "🛒";
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// FX rates: how many INR one unit of each currency is worth. MUST stay in sync
// with utils/priceLookup.ts (INR_PER) and the frontend pricebook.tsx FX_TO_INR.
// Receipts/expenses can be recorded in different currencies than the account's
// display currency, so we pivot through INR before summing.
const FX_TO_INR: Record<string, number> = { INR: 1, AED: 25.34, USD: 93, EUR: 89, GBP: 104 };
function convertCurrency(
  amount: number,
  from: string | null | undefined,
  to: string | null | undefined,
): number {
  const f = (from || "INR").toUpperCase();
  const t = (to || "INR").toUpperCase();
  if (f === t || !amount) return amount;
  const fromRate = FX_TO_INR[f] ?? 1;
  const toRate = FX_TO_INR[t] ?? 1;
  return (amount * fromRate) / toRate;
}

// ─── types ──────────────────────────────────────────────────────────────────

interface ReceiptItemRow {
  name: string;
  quantity: number | null;
  unit_price: number | null;
  total_price: number | null;
  is_provision: boolean | null;
  category: string | null;
}

// Minimal scan shape used by the per-month total helper.
interface ScanRow {
  scanned_at: string;
  currency: string | null;
  receipt_items: ReceiptItemRow[] | null;
}

// Richer scan shape used by the window-based endpoints (adds vendor + currency).
interface ScanRowFull extends ScanRow {
  store_name: string | null;
  currency: string | null;
}

interface ExpenseRow {
  expense_date: string;
  category: string | null;
  amount: number | null;
  currency: string | null;
}

interface ExpenseRowFull extends ExpenseRow {
  currency: string | null;
  description: string | null;
}

function itemPrice(it: ReceiptItemRow): number {
  if (it.total_price != null && Number.isFinite(Number(it.total_price))) {
    return Number(it.total_price);
  }
  return (Number(it.unit_price) || 0) * (Number(it.quantity) || 1);
}

// ─── time window resolution ───────────────────────────────────────────────────
// Every spend endpoint accepts EITHER `month=YYYY-MM` (default: current month)
// OR a custom `from`/`to` (YYYY-MM-DD) range. This helper normalises both into
// a single window descriptor so the query + aggregation code stays uniform.

interface DayCell {
  date: string; // YYYY-MM-DD
  label: string;
}

interface SpendWindow {
  startISO: string; // for scanned_at (timestamptz), inclusive
  endISO: string;   // exclusive
  startDate: string; // YYYY-MM-DD for expense_date / plan_date, inclusive
  endDate: string;   // YYYY-MM-DD exclusive
  isMonth: boolean;
  month: string | null;
  from: string | null;
  to: string | null;
  days: DayCell[];
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function resolveWindow(query: AuthenticatedRequest["query"]): { win?: SpendWindow; error?: string } {
  const from = query.from as string | undefined;
  const to = query.to as string | undefined;

  if (from || to) {
    const re = /^\d{4}-\d{2}-\d{2}$/;
    if (!from || !to || !re.test(from) || !re.test(to)) {
      return { error: "from and to must both be YYYY-MM-DD" };
    }
    if (from > to) return { error: "from must be on or before to" };

    const endExcl = addDays(to, 1);
    const days: DayCell[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      days.push({ date: d, label: d.slice(5) }); // MM-DD
      if (days.length > 370) break; // safety cap for absurd ranges
    }
    return {
      win: {
        startISO: `${from}T00:00:00.000Z`,
        endISO: `${endExcl}T00:00:00.000Z`,
        startDate: from,
        endDate: endExcl,
        isMonth: false,
        month: null,
        from,
        to,
        days,
      },
    };
  }

  const month = (query.month as string | undefined) || currentMonthStr();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return { error: "month must be YYYY-MM" };
  }
  const [year, mon] = month.split("-").map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const startDate = `${year}-${pad(mon)}-01`;
  const endDate = mon === 12 ? `${year + 1}-01-01` : `${year}-${pad(mon + 1)}-01`;
  const days: DayCell[] = [];
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({ date: `${year}-${pad(mon)}-${pad(i)}`, label: String(i) });
  }
  return {
    win: {
      startISO: new Date(Date.UTC(year, mon - 1, 1)).toISOString(),
      endISO: new Date(Date.UTC(year, mon, 1)).toISOString(),
      startDate,
      endDate,
      isMonth: true,
      month,
      from: null,
      to: null,
      days,
    },
  };
}

/** Optional `categories=a,b,c` filter. Returns null when not present. */
function parseCategories(query: AuthenticatedRequest["query"]): Set<string> | null {
  const raw = query.categories as string | undefined;
  if (!raw) return null;
  const arr = raw.split(",").map((s) => s.trim()).filter(Boolean);
  return arr.length ? new Set(arr) : null;
}

// ─── data fetchers ────────────────────────────────────────────────────────────

/** Fetch the raw rows that make up a month's spend (receipts + household). */
async function fetchMonthRows(
  userId: string,
  year: number,
  mon: number,
): Promise<{ scans: ScanRow[]; expenses: ExpenseRow[] }> {
  const startISO = new Date(Date.UTC(year, mon - 1, 1)).toISOString();
  const endISO = new Date(Date.UTC(year, mon, 1)).toISOString();
  const startDate = `${year}-${pad(mon)}-01`;
  const nextMonthDate =
    mon === 12 ? `${year + 1}-01-01` : `${year}-${pad(mon + 1)}-01`;

  const [scansRes, expensesRes] = await Promise.all([
    supabaseAdmin
      .from("receipt_scans")
      .select("scanned_at, currency, receipt_items(name, quantity, unit_price, total_price, is_provision, category)")
      .eq("user_id", userId)
      .gte("scanned_at", startISO)
      .lt("scanned_at", endISO),
    supabaseAdmin
      .from("household_expenses")
      .select("expense_date, category, amount, currency")
      .eq("user_id", userId)
      .gte("expense_date", startDate)
      .lt("expense_date", nextMonthDate),
  ]);

  if (scansRes.error) throw new Error(scansRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);

  return {
    scans: (scansRes.data ?? []) as ScanRow[],
    expenses: (expensesRes.data ?? []) as ExpenseRow[],
  };
}

/** Fetch the richer rows (vendor, currency, description) for a window. */
async function fetchWindow(
  userId: string,
  win: SpendWindow,
): Promise<{ scans: ScanRowFull[]; expenses: ExpenseRowFull[] }> {
  const [scansRes, expensesRes] = await Promise.all([
    supabaseAdmin
      .from("receipt_scans")
      .select("scanned_at, store_name, currency, receipt_items(name, quantity, unit_price, total_price, is_provision, category)")
      .eq("user_id", userId)
      .gte("scanned_at", win.startISO)
      .lt("scanned_at", win.endISO),
    supabaseAdmin
      .from("household_expenses")
      .select("expense_date, category, amount, currency, description")
      .eq("user_id", userId)
      .gte("expense_date", win.startDate)
      .lt("expense_date", win.endDate),
  ]);

  if (scansRes.error) throw new Error(scansRes.error.message);
  if (expensesRes.error) throw new Error(expensesRes.error.message);

  return {
    scans: (scansRes.data ?? []) as ScanRowFull[],
    expenses: (expensesRes.data ?? []) as ExpenseRowFull[],
  };
}

function totalOf(
  rows: { scans: ScanRow[]; expenses: ExpenseRow[] },
  displayCurrency: string,
): number {
  let total = 0;
  for (const scan of rows.scans) {
    for (const it of scan.receipt_items ?? []) {
      total += convertCurrency(itemPrice(it), scan.currency, displayCurrency);
    }
  }
  for (const e of rows.expenses) {
    total += convertCurrency(Number(e.amount) || 0, e.currency, displayCurrency);
  }
  return total;
}

async function fetchMeta(userId: string): Promise<Record<string, unknown>> {
  const r = await supabaseAdmin.auth.admin.getUserById(userId);
  return (r.data?.user?.user_metadata ?? {}) as Record<string, unknown>;
}

// Account country can live under `country` or the `n` shorthand the API uses to
// keep profile payloads small (mirrors region.ts profileCountry).
function currencyFromMeta(meta: Record<string, unknown>): string {
  const country = (meta.country ?? meta.n) as string | undefined;
  return currencyForCountry(country);
}

function catIncluded(category: string | null, cats: Set<string> | null): boolean {
  return !cats || cats.has(category || "Other");
}

// ─── GET /spend/summary ────────────────────────────────────────────────────────
// Combined receipts + household analytics for a month (or custom from/to range):
// budget-vs-actual with pace projection, month-over-month delta, a dense day
// histogram, a category breakdown, and top line-items. Honours `categories`.
router.get(
  "/spend/summary",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { win, error } = resolveWindow(req.query);
    if (error || !win) {
      res.status(400).json({ error });
      return;
    }
    const cats = parseCategories(req.query);

    let rows: { scans: ScanRowFull[]; expenses: ExpenseRowFull[] };
    let meta: Record<string, unknown>;
    let lastMonthTotal = 0;
    try {
      const [r, m] = await Promise.all([fetchWindow(userId, win), fetchMeta(userId)]);
      rows = r;
      meta = m;
      if (win.isMonth && win.month) {
        const [y, mon] = win.month.split("-").map(Number);
        const pm = mon === 1 ? 12 : mon - 1;
        const py = mon === 1 ? y - 1 : y;
        lastMonthTotal = totalOf(await fetchMonthRows(userId, py, pm), currencyFromMeta(m));
      }
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }

    const currency = currencyFromMeta(meta);
    const monthlyBudget =
      typeof meta.monthly_budget === "number" && meta.monthly_budget > 0
        ? (meta.monthly_budget as number)
        : null;

    const dayMap = new Map<string, number>();
    const categoryMap = new Map<string, number>();
    const itemMap = new Map<string, { amount: number; quantity: number }>();
    let total = 0;
    // Budget total tracks ONLY food/provision receipt items — the monthly
    // budget is set for food & provisions, not all household spend.
    let provisionTotal = 0;

    for (const scan of rows.scans) {
      const dateKey = scan.scanned_at.slice(0, 10);
      for (const it of scan.receipt_items ?? []) {
        const cat = it.category || "Other";
        if (!catIncluded(cat, cats)) continue;
        const price = convertCurrency(itemPrice(it), scan.currency, currency);
        total += price;
        if (it.is_provision === true) provisionTotal += price;
        dayMap.set(dateKey, (dayMap.get(dateKey) ?? 0) + price);
        categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + price);
        const name = it.name?.trim() || "Item";
        const existing = itemMap.get(name) ?? { amount: 0, quantity: 0 };
        existing.amount += price;
        existing.quantity += Number(it.quantity) || 1;
        itemMap.set(name, existing);
      }
    }

    for (const e of rows.expenses) {
      if (!catIncluded("Household", cats)) continue;
      const amt = convertCurrency(Number(e.amount) || 0, e.currency, currency);
      total += amt;
      const dateKey = e.expense_date.slice(0, 10);
      dayMap.set(dateKey, (dayMap.get(dateKey) ?? 0) + amt);
      categoryMap.set("Household", (categoryMap.get("Household") ?? 0) + amt);
    }

    const by_day = win.days.map((d, i) => ({
      day: i + 1,
      label: d.label,
      amount: round2(dayMap.get(d.date) ?? 0),
    }));

    const by_category = Array.from(categoryMap.entries())
      .map(([category, amount]) => ({ category, emoji: emojiFor(category), amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount);

    const top_items = Array.from(itemMap.entries())
      .map(([name, v]) => ({ name, amount: round2(v.amount), quantity: round2(v.quantity) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    // Pace projection + month-over-month only make sense for whole-month views.
    const daysSpan = win.days.length;
    let daysElapsed: number;
    let projectedTotal: number;
    let budgetProjectedTotal: number;
    let vsLastMonthPct: number | null;
    if (win.isMonth && win.month) {
      const nowMonth = currentMonthStr();
      if (win.month === nowMonth) daysElapsed = new Date().getDate();
      else if (win.month < nowMonth) daysElapsed = daysSpan;
      else daysElapsed = 0;
      projectedTotal = daysElapsed > 0 ? Math.round((total / daysElapsed) * daysSpan) : 0;
      budgetProjectedTotal = daysElapsed > 0 ? Math.round((provisionTotal / daysElapsed) * daysSpan) : 0;
      vsLastMonthPct =
        lastMonthTotal > 0 ? Math.round(((total - lastMonthTotal) / lastMonthTotal) * 100) : null;
    } else {
      daysElapsed = daysSpan;
      projectedTotal = Math.round(total);
      budgetProjectedTotal = Math.round(provisionTotal);
      vsLastMonthPct = null;
    }

    // Budget usage is measured against food/provision spend only.
    const budgetUsedPct =
      monthlyBudget && monthlyBudget > 0 ? Math.round((provisionTotal / monthlyBudget) * 100) : 0;

    res.json({
      month: win.month,
      from: win.from,
      to: win.to,
      currency,
      total: round2(total),
      budget_total: round2(provisionTotal),
      monthly_budget: monthlyBudget,
      budget_used_pct: budgetUsedPct,
      projected_total: projectedTotal,
      budget_projected_total: budgetProjectedTotal,
      days_elapsed: daysElapsed,
      days_in_month: daysSpan,
      last_month_total: round2(lastMonthTotal),
      vs_last_month_pct: vsLastMonthPct,
      by_day,
      by_category,
      top_items,
    });
  },
);

// ─── GET /spend/trend?months=6 ─────────────────────────────────────────────────
// Combined total per month for the last N months (default 6), oldest → newest.
router.get(
  "/spend/trend",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    let n = Number(req.query.months);
    if (!Number.isFinite(n) || n < 1) n = 6;
    n = Math.min(Math.floor(n), 24);

    const now = new Date();
    const months = Array.from({ length: n }, (_, idx) => {
      const i = n - 1 - idx;
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      return { y: d.getFullYear(), m: d.getMonth() + 1, str: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` };
    });

    try {
      const [meta, monthRows] = await Promise.all([
        fetchMeta(userId),
        Promise.all(months.map((mm) => fetchMonthRows(userId, mm.y, mm.m))),
      ]);
      const currency = currencyFromMeta(meta);
      const totals = monthRows.map((r) => totalOf(r, currency));
      res.json({
        currency,
        months: months.map((mm, i) => ({ month: mm.str, total: round2(totals[i]) })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  },
);

// ─── GET /spend/by-vendor ──────────────────────────────────────────────────────
// Group the window's receipt spend by store_name. Household expenses carry no
// vendor, so they are excluded. Returns an empty array when no receipt has a
// store_name (the client then hides the "By store" toggle). Honours `categories`.
router.get(
  "/spend/by-vendor",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { win, error } = resolveWindow(req.query);
    if (error || !win) {
      res.status(400).json({ error });
      return;
    }
    const cats = parseCategories(req.query);

    let rows: { scans: ScanRowFull[]; expenses: ExpenseRowFull[] };
    let meta: Record<string, unknown>;
    try {
      [rows, meta] = await Promise.all([fetchWindow(userId, win), fetchMeta(userId)]);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }

    const currency = currencyFromMeta(meta);
    const map = new Map<string, number>();
    for (const scan of rows.scans) {
      const vendor = (scan.store_name || "").trim();
      if (!vendor) continue;
      let amt = 0;
      for (const it of scan.receipt_items ?? []) {
        if (!catIncluded(it.category, cats)) continue;
        amt += convertCurrency(itemPrice(it), scan.currency, currency);
      }
      if (amt > 0) map.set(vendor, (map.get(vendor) ?? 0) + amt);
    }

    const totalV = Array.from(map.values()).reduce((a, b) => a + b, 0);
    const by_vendor = Array.from(map.entries())
      .map(([vendor, amount]) => ({
        vendor,
        amount: round2(amount),
        share_pct: totalV > 0 ? Math.round((amount / totalV) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    res.json({ currency, by_vendor });
  },
);

// ─── GET /spend/per-meal ───────────────────────────────────────────────────────
// Grocery (receipt) spend ÷ (planned meal slots × household people).
router.get(
  "/spend/per-meal",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { win, error } = resolveWindow(req.query);
    if (error || !win) {
      res.status(400).json({ error });
      return;
    }
    const cats = parseCategories(req.query);

    let rows: { scans: ScanRowFull[]; expenses: ExpenseRowFull[] };
    let meta: Record<string, unknown>;
    let profileRes: { data: { household_size: number | null } | null };
    let mealRes: {
      data: Array<{ breakfast: string | null; lunch: string | null; snack: string | null; dinner: string | null }> | null;
      error: { message: string } | null;
    };
    try {
      [rows, meta, profileRes, mealRes] = await Promise.all([
        fetchWindow(userId, win),
        fetchMeta(userId),
        supabaseAdmin.from("profiles").select("household_size").eq("id", userId).maybeSingle(),
        supabaseAdmin
          .from("meal_plans")
          .select("breakfast, lunch, snack, dinner")
          .eq("user_id", userId)
          .gte("plan_date", win.startDate)
          .lt("plan_date", win.endDate),
      ]);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
    if (mealRes.error) {
      res.status(500).json({ error: mealRes.error.message });
      return;
    }

    // Cost-per-meal must reflect only food/grocery provisions — exclude
    // non-provision receipt lines (toiletries, household goods, etc.).
    const currency = currencyFromMeta(meta);
    let groceryTotal = 0;
    for (const scan of rows.scans) {
      for (const it of scan.receipt_items ?? []) {
        if (it.is_provision !== true) continue;
        if (!catIncluded(it.category, cats)) continue;
        groceryTotal += convertCurrency(itemPrice(it), scan.currency, currency);
      }
    }

    let mealsCount = 0;
    for (const r of mealRes.data ?? []) {
      for (const slot of [r.breakfast, r.lunch, r.snack, r.dinner]) {
        if (slot && String(slot).trim()) mealsCount++;
      }
    }

    // Default to 1 only when no profile row exists; an explicit 0 is preserved
    // so cost_per_person_per_meal correctly returns null.
    const people = Number(profileRes.data?.household_size ?? 1);
    const costPerPersonPerMeal =
      mealsCount > 0 && people > 0 ? Math.round(groceryTotal / (mealsCount * people)) : null;

    res.json({
      currency,
      grocery_total: round2(groceryTotal),
      meals_count: mealsCount,
      people,
      cost_per_person_per_meal: costPerPersonPerMeal,
    });
  },
);

// ─── GET /spend/export?format=csv ──────────────────────────────────────────────
// Streams a CSV statement of the window's receipt line-items + household
// expenses with a trailing total row. PDF is intentionally unsupported (no PDF
// dependency in the repo). Honours `categories`.
function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

router.get(
  "/spend/export",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const format = ((req.query.format as string) || "csv").toLowerCase();
    if (format !== "csv") {
      res.status(400).json({ error: "Only format=csv is supported" });
      return;
    }
    const { win, error } = resolveWindow(req.query);
    if (error || !win) {
      res.status(400).json({ error });
      return;
    }
    const cats = parseCategories(req.query);

    let rows: { scans: ScanRowFull[]; expenses: ExpenseRowFull[] };
    let meta: Record<string, unknown>;
    try {
      [rows, meta] = await Promise.all([fetchWindow(userId, win), fetchMeta(userId)]);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }
    const fallbackCurrency = currencyFromMeta(meta);

    const lines: string[][] = [["Date", "Vendor", "Item", "Category", "Amount", "Currency"]];
    let total = 0;

    const sortedScans = [...rows.scans].sort((a, b) => a.scanned_at.localeCompare(b.scanned_at));
    for (const scan of sortedScans) {
      const date = scan.scanned_at.slice(0, 10);
      for (const it of scan.receipt_items ?? []) {
        const cat = it.category || "Other";
        if (!catIncluded(cat, cats)) continue;
        const amt = convertCurrency(itemPrice(it), scan.currency, fallbackCurrency);
        total += amt;
        lines.push([
          date,
          scan.store_name || "",
          it.name || "",
          cat,
          amt.toFixed(2),
          fallbackCurrency,
        ]);
      }
    }

    const sortedExpenses = [...rows.expenses].sort((a, b) => a.expense_date.localeCompare(b.expense_date));
    for (const e of sortedExpenses) {
      if (!catIncluded("Household", cats)) continue;
      const amt = convertCurrency(Number(e.amount) || 0, e.currency, fallbackCurrency);
      total += amt;
      lines.push([
        e.expense_date.slice(0, 10),
        "Household",
        e.description || "",
        e.category || "Household",
        amt.toFixed(2),
        fallbackCurrency,
      ]);
    }

    lines.push(["", "", "", "Total", total.toFixed(2), fallbackCurrency]);

    const csv = lines.map((r) => r.map(csvEscape).join(",")).join("\r\n");
    const label = win.isMonth && win.month ? win.month : `${win.from}_to_${win.to}`;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="nestnutrin-spend-${label}.csv"`);
    res.send(csv);
  },
);

export default router;
