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

interface ReceiptItemRow {
  name: string;
  quantity: number | null;
  unit_price: number | null;
  total_price: number | null;
  is_provision: boolean | null;
  category: string | null;
}

interface ScanRow {
  scanned_at: string;
  receipt_items: ReceiptItemRow[] | null;
}

interface ExpenseRow {
  expense_date: string;
  category: string | null;
  amount: number | null;
}

function itemPrice(it: ReceiptItemRow): number {
  if (it.total_price != null && Number.isFinite(Number(it.total_price))) {
    return Number(it.total_price);
  }
  return (Number(it.unit_price) || 0) * (Number(it.quantity) || 1);
}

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
      .select("scanned_at, receipt_items(name, quantity, unit_price, total_price, is_provision, category)")
      .eq("user_id", userId)
      .gte("scanned_at", startISO)
      .lt("scanned_at", endISO),
    supabaseAdmin
      .from("household_expenses")
      .select("expense_date, category, amount")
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

function totalOf(rows: { scans: ScanRow[]; expenses: ExpenseRow[] }): number {
  let total = 0;
  for (const scan of rows.scans) {
    for (const it of scan.receipt_items ?? []) total += itemPrice(it);
  }
  for (const e of rows.expenses) total += Number(e.amount) || 0;
  return total;
}

// ─── GET /spend/summary?month=YYYY-MM ──────────────────────────────────────────
// Monthly spend analytics for the SpendLens summary: combined receipts +
// household totals, budget-vs-actual with pace projection, month-over-month
// delta, a dense day histogram, a category breakdown, and top line-items.
router.get(
  "/spend/summary",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const month = (req.query.month as string | undefined) || currentMonthStr();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      res.status(400).json({ error: "month must be YYYY-MM" });
      return;
    }

    const [year, mon] = month.split("-").map(Number);
    const daysInMonth = new Date(year, mon, 0).getDate();

    // Previous month (for the vs-last-month chip).
    const prevMon = mon === 1 ? 12 : mon - 1;
    const prevYear = mon === 1 ? year - 1 : year;

    let curRows: { scans: ScanRow[]; expenses: ExpenseRow[] };
    let lastMonthTotal: number;
    let meta: Record<string, unknown>;
    try {
      const [cur, prev, userRes] = await Promise.all([
        fetchMonthRows(userId, year, mon),
        fetchMonthRows(userId, prevYear, prevMon),
        supabaseAdmin.auth.admin.getUserById(userId),
      ]);
      curRows = cur;
      lastMonthTotal = totalOf(prev);
      meta = (userRes.data?.user?.user_metadata ?? {}) as Record<string, unknown>;
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
      return;
    }

    // Account country can live under `country` or the `n` shorthand the API
    // uses to keep profile payloads small (mirrors region.ts profileCountry).
    const country = (meta.country ?? meta.n) as string | undefined;
    const currency = currencyForCountry(country);
    const monthlyBudget =
      typeof meta.monthly_budget === "number" && meta.monthly_budget > 0
        ? (meta.monthly_budget as number)
        : null;

    // Dense day buckets (1..daysInMonth, zero-filled).
    const dayTotals = new Array<number>(daysInMonth + 1).fill(0);
    const categoryMap = new Map<string, number>();
    const itemMap = new Map<string, { amount: number; quantity: number }>();
    let total = 0;

    for (const scan of curRows.scans) {
      const day = Number(scan.scanned_at.slice(8, 10)) || 1;
      for (const it of scan.receipt_items ?? []) {
        const price = itemPrice(it);
        total += price;
        if (day >= 1 && day <= daysInMonth) dayTotals[day] += price;
        const cat = it.category || "Other";
        categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + price);
        const name = it.name?.trim() || "Item";
        const existing = itemMap.get(name) ?? { amount: 0, quantity: 0 };
        existing.amount += price;
        existing.quantity += Number(it.quantity) || 1;
        itemMap.set(name, existing);
      }
    }

    for (const e of curRows.expenses) {
      const amt = Number(e.amount) || 0;
      total += amt;
      const day = Number(e.expense_date.slice(8, 10)) || 1;
      if (day >= 1 && day <= daysInMonth) dayTotals[day] += amt;
      categoryMap.set("Household", (categoryMap.get("Household") ?? 0) + amt);
    }

    const by_day = Array.from({ length: daysInMonth }, (_, i) => ({
      day: i + 1,
      amount: round2(dayTotals[i + 1]),
    }));

    const by_category = Array.from(categoryMap.entries())
      .map(([category, amount]) => ({ category, emoji: emojiFor(category), amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount);

    const top_items = Array.from(itemMap.entries())
      .map(([name, v]) => ({ name, amount: round2(v.amount), quantity: round2(v.quantity) }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    // Pace projection: scale the run-rate so far across the whole month.
    const nowMonth = currentMonthStr();
    let daysElapsed: number;
    if (month === nowMonth) daysElapsed = new Date().getDate();
    else if (month < nowMonth) daysElapsed = daysInMonth;
    else daysElapsed = 0;

    const projectedTotal =
      daysElapsed > 0 ? Math.round((total / daysElapsed) * daysInMonth) : 0;

    const budgetUsedPct =
      monthlyBudget && monthlyBudget > 0 ? Math.round((total / monthlyBudget) * 100) : 0;

    const vsLastMonthPct =
      lastMonthTotal > 0 ? Math.round(((total - lastMonthTotal) / lastMonthTotal) * 100) : null;

    res.json({
      month,
      currency,
      total: round2(total),
      monthly_budget: monthlyBudget,
      budget_used_pct: budgetUsedPct,
      projected_total: projectedTotal,
      days_elapsed: daysElapsed,
      days_in_month: daysInMonth,
      last_month_total: round2(lastMonthTotal),
      vs_last_month_pct: vsLastMonthPct,
      by_day,
      by_category,
      top_items,
    });
  },
);

export default router;
