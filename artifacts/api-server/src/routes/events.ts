// Product analytics sink. Receives small batches of client events and stores
// them in `app_events` (service role). If the table hasn't been created yet
// this no-ops with 200 so shipping the client is safe before the migration is
// run. See supabase/app_events_migration.sql.
import { Router, type IRouter } from "express";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";

const router: IRouter = Router();

interface InEvent {
  event?: unknown;
  props?: unknown;
  ts?: unknown;
}

router.post("/events", requireAuth, async (req, res) => {
  const userId = (req as AuthenticatedRequest).userId!;
  const body = req.body as { session_id?: unknown; events?: unknown };
  const rawList = Array.isArray(body.events) ? (body.events as InEvent[]) : [];
  const sessionId = typeof body.session_id === "string" ? body.session_id.slice(0, 64) : null;

  // Sanitize + cap: at most 50 events/request, small string/JSON fields only.
  const rows = rawList
    .slice(0, 50)
    .map((e) => {
      const name = typeof e.event === "string" ? e.event.slice(0, 80) : "";
      if (!name) return null;
      const props =
        e.props && typeof e.props === "object" && !Array.isArray(e.props) ? e.props : {};
      const clientTs = Number(e.ts);
      return {
        user_id: userId,
        session_id: sessionId,
        event: name,
        props,
        client_ts: Number.isFinite(clientTs) ? new Date(clientTs).toISOString() : null,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) {
    res.json({ ok: true, stored: 0 });
    return;
  }

  try {
    const { error } = await supabaseAdmin.from("app_events").insert(rows);
    if (error) {
      // Missing table (42P01) or any storage issue: never fail the client.
      res.json({ ok: true, stored: 0, note: "events not stored" });
      return;
    }
    res.json({ ok: true, stored: rows.length });
  } catch {
    res.json({ ok: true, stored: 0 });
  }
});

export default router;
