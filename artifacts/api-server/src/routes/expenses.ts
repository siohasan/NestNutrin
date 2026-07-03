// Household Expenses ledger — non-grocery outgoings (rent, utilities, maid,
// transport, school fees, etc.). Companion to receipts.ts: receipts hold
// grocery line-items that sync to the kitchen, expenses hold everything
// else for monthly tracking.
//
// Endpoints:
//   POST   /api/expenses/scan          — OCR a handwritten/printed expense note
//   GET    /api/expenses?month=YYYY-MM — list (optionally filtered by month)
//   POST   /api/expenses               — bulk-create (used after scan-review and manual add)
//   PATCH  /api/expenses/:id           — edit a single row
//   DELETE /api/expenses/:id           — delete a single row
//   GET    /api/expenses/summary?month=YYYY-MM — totals + per-category breakdown

import { Router, type IRouter, type Response } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import { resolveImageDataUrl } from "../utils/imageInput";
import { generateContentWithTimeout } from "../lib/geminiTimeout";

const router: IRouter = Router();

const ALLOWED_CATEGORIES = [
  "Rent", "Utilities", "Internet", "Mobile", "Maid", "Cook", "Driver",
  "Transport", "Fuel", "School Fees", "Tuition", "Healthcare", "Insurance",
  "Subscriptions", "Entertainment", "Dining Out", "Travel", "Shopping",
  "Gifts", "Loan / EMI", "Other",
];

interface ExpenseLine {
  category: string;
  description?: string | null;
  amount: number;
  currency?: string | null;
  expense_date?: string | null; // YYYY-MM-DD
}

interface ScanResult {
  valid: boolean;
  reason?: string;
  currency?: string;
  expense_date?: string;
  lines?: ExpenseLine[];
}

// ─── OCR scan ────────────────────────────────────────────────────────────────

// Cap the image payload to ~8 MB of base64 (~6 MB raw) to bound abuse / cost
// of upstream Gemini calls on this authenticated endpoint.
const MAX_IMAGE_DATA_URL_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

router.post(
  "/expenses/scan",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const image_data_url = resolveImageDataUrl(req.body);
    if (!image_data_url) {
      res.status(400).json({ valid: false, reason: "image_base64 required" });
      return;
    }
    if (image_data_url.length > MAX_IMAGE_DATA_URL_BYTES) {
      res.status(413).json({ valid: false, reason: "Image too large (max ~6 MB)" });
      return;
    }
    const mimeMatch = image_data_url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    if (!mimeMatch || !ALLOWED_IMAGE_MIMES.has(mimeMatch[1])) {
      res.status(415).json({ valid: false, reason: "Unsupported image type (jpeg/png/webp)" });
      return;
    }
    try {
      const parsed = await scanExpenseImage(image_data_url);
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Scan failed";
      res.status(500).json({ valid: false, reason: msg });
    }
  },
);

async function scanExpenseImage(imageDataUrl: string): Promise<ScanResult> {
  const base64 = imageDataUrl.replace(/^data:image\/(\w+);base64,/, "");
  const mimeMatch = imageDataUrl.match(/^data:(image\/\w+);base64,/);
  const mimeType = (mimeMatch?.[1] ?? "image/jpeg") as
    | "image/jpeg" | "image/png" | "image/webp";

  const prompt = `You extract household expense entries from images.

ACCEPT: handwritten notes, typed lists, photos of paper, screenshots of bank
transfers, formal invoices — anything that lists one or more
non-grocery household expenses with amounts. Examples of valid
items: Rent, Internet, Maid salary, Driver, School fees, Electricity
bill, Gym subscription, Fuel, Repairs.

REJECT only if: the image truly contains no expense information
(landscape photo, blank page, food picture, identity document, etc.).

STEP 1 — VALIDATE. If not an expense list, respond with EXACTLY:
{"valid":false,"reason":"<short reason>"}

STEP 2 — EXTRACT. Otherwise respond with EXACTLY:
{
  "valid": true,
  "currency": "<ISO code, infer from symbols/context: AED, INR, USD, etc.>",
  "expense_date": "<YYYY-MM-DD or null if not on the note>",
  "lines": [
    {
      "category": "<one of: ${ALLOWED_CATEGORIES.join(", ")}>",
      "description": "<short label e.g. 'West Village apt' or null>",
      "amount": <number, no currency symbol>
    }
  ]
}

Rules:
- Pick the single best category for each line.
- "Rent" for housing; "Utilities" for electricity/water/gas; "Internet" for
  broadband/wifi; "Mobile" for phone bills; "Maid" for housekeeper.
- amount must be a positive number.
- Respond ONLY with the JSON object, no markdown, no commentary.`;

  const response = await generateContentWithTimeout({
    model: "gemini-2.5-flash",
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data: base64 } },
          { text: prompt },
        ],
      },
    ],
    config: { maxOutputTokens: 4096 },
  }, 30_000);

  const text = (response.text ?? "").trim();
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/, "").trim();

  try {
    const parsed = JSON.parse(cleaned) as ScanResult;
    if (parsed.valid && Array.isArray(parsed.lines)) {
      // Coerce categories to the allowed set; default to "Other".
      parsed.lines = parsed.lines
        .map(l => ({
          ...l,
          category: ALLOWED_CATEGORIES.includes(l.category) ? l.category : "Other",
          amount: Number(l.amount) || 0,
          description: typeof l.description === "string" ? l.description : null,
        }))
        .filter(l => l.amount > 0);
    }
    return parsed;
  } catch {
    return { valid: false, reason: "Failed to parse AI response" };
  }
}

// ─── list ────────────────────────────────────────────────────────────────────

router.get(
  "/expenses",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const month = (req.query.month as string | undefined) || undefined;
    if (month !== undefined && !/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: "month must be YYYY-MM" });
      return;
    }
    let query = supabaseAdmin
      .from("household_expenses")
      .select("*")
      .eq("user_id", userId)
      .order("expense_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (month) {
      const start = `${month}-01`;
      const [y, m] = month.split("-").map(Number);
      const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      query = query.gte("expense_date", start).lt("expense_date", nextMonth);
    }
    const { data, error } = await query;
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.json(data ?? []);
  },
);

// ─── bulk create ─────────────────────────────────────────────────────────────

router.post(
  "/expenses",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { lines, source = "manual", scan_batch_id } = (req.body ?? {}) as {
      lines?: ExpenseLine[];
      source?: "manual" | "scan";
      scan_batch_id?: string;
    };
    if (!Array.isArray(lines) || lines.length === 0) {
      res.status(400).json({ error: "lines[] required" });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const rows = lines
      .filter(l => l && Number(l.amount) > 0 && typeof l.category === "string")
      .map(l => ({
        user_id: userId,
        expense_date: (l.expense_date && /^\d{4}-\d{2}-\d{2}$/.test(l.expense_date))
          ? l.expense_date : today,
        category: ALLOWED_CATEGORIES.includes(l.category) ? l.category : "Other",
        description: l.description ?? null,
        amount: Number(l.amount),
        currency: (l.currency || "INR").toUpperCase(),
        source,
        scan_batch_id: scan_batch_id ?? null,
      }));
    if (rows.length === 0) {
      res.status(400).json({ error: "no valid lines" });
      return;
    }
    const { data, error } = await supabaseAdmin
      .from("household_expenses")
      .insert(rows)
      .select();
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.status(201).json({ inserted: data?.length ?? 0, rows: data ?? [] });
  },
);

// ─── patch ───────────────────────────────────────────────────────────────────

router.patch(
  "/expenses/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { id } = req.params;
    const body = (req.body ?? {}) as Partial<ExpenseLine> & { notes?: string };
    const patch: Record<string, unknown> = {};
    if (body.category !== undefined) {
      patch.category = ALLOWED_CATEGORIES.includes(body.category) ? body.category : "Other";
    }
    if (body.description !== undefined) patch.description = body.description;
    if (body.amount !== undefined) patch.amount = Number(body.amount);
    if (body.currency !== undefined) patch.currency = String(body.currency).toUpperCase();
    if (body.expense_date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(body.expense_date))) {
      patch.expense_date = body.expense_date;
    }
    if (body.notes !== undefined) patch.notes = body.notes;
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: "no patchable fields" });
      return;
    }
    const { data, error } = await supabaseAdmin
      .from("household_expenses")
      .update(patch)
      .eq("id", id)
      .eq("user_id", userId)
      .select()
      .maybeSingle();
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    if (!data) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.json(data);
  },
);

// ─── delete ──────────────────────────────────────────────────────────────────

router.delete(
  "/expenses/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const { id } = req.params;
    const { error } = await supabaseAdmin
      .from("household_expenses")
      .delete()
      .eq("id", id)
      .eq("user_id", userId);
    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }
    res.status(204).end();
  },
);

// ─── monthly summary ─────────────────────────────────────────────────────────

router.get(
  "/expenses/summary",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const month = (req.query.month as string | undefined) || (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    })();
    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: "month must be YYYY-MM" });
      return;
    }
    const start = `${month}-01`;
    const [y, m] = month.split("-").map(Number);
    const nextMonth = m === 12
      ? `${y + 1}-01-01`
      : `${y}-${String(m + 1).padStart(2, "0")}-01`;

    const { data, error } = await supabaseAdmin
      .from("household_expenses")
      .select("category,amount,currency")
      .eq("user_id", userId)
      .gte("expense_date", start)
      .lt("expense_date", nextMonth);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    // Group by currency first, then by category within each currency. Summing
    // across currencies (e.g. INR + AED) would be meaningless.
    interface CatAgg { category: string; total: number; count: number }
    interface CurAgg { currency: string; total: number; count: number; byCat: Map<string, CatAgg> }
    const byCurrency = new Map<string, CurAgg>();
    for (const row of data ?? []) {
      const cur = ((row.currency as string) || "INR").toUpperCase();
      const cat = (row.category as string) || "Other";
      const amt = Number(row.amount) || 0;
      const cAgg = byCurrency.get(cur)
        ?? { currency: cur, total: 0, count: 0, byCat: new Map() };
      cAgg.total += amt;
      cAgg.count += 1;
      const cat2 = cAgg.byCat.get(cat) ?? { category: cat, total: 0, count: 0 };
      cat2.total += amt;
      cat2.count += 1;
      cAgg.byCat.set(cat, cat2);
      byCurrency.set(cur, cAgg);
    }
    const currencies = Array.from(byCurrency.values())
      .map(c => ({
        currency: c.currency,
        total: c.total,
        count: c.count,
        categories: Array.from(c.byCat.values()).sort((a, b) => b.total - a.total),
      }))
      .sort((a, b) => b.total - a.total);

    // Backwards-compatible single-currency view: pick the largest bucket so
    // single-currency users keep a flat shape; multi-currency users should
    // prefer `currencies[]` to avoid mixing units.
    const primary = currencies[0];
    res.json({
      month,
      currency: primary?.currency ?? "INR",
      total: primary?.total ?? 0,
      count: (data ?? []).length,
      categories: primary?.categories ?? [],
      currencies,
    });
  },
);

export default router;
