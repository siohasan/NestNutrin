import type { Response, NextFunction } from "express";
import { supabaseAdmin } from "../lib/supabase";
import type { AuthenticatedRequest } from "./auth";

/**
 * Shared requireAdmin middleware.
 *
 * Authorization check order (most secure first):
 * 1. auth user app_metadata.role === 'admin'
 *    → Only writable by the service-role client; regular users cannot
 *      modify app_metadata via the anon/user-scoped JWT, eliminating
 *      self-promotion via Supabase row-level updates.
 * 2. profiles.role === 'admin' read via supabaseAdmin (service-role)
 *    → Service-role bypasses RLS entirely, so even if a user managed to
 *      UPDATE their profiles row via the anon client, the server reads
 *      the authoritative DB state, not the client-supplied value.
 *
 * Use as: router.get("/...", requireAuth, requireAdmin, handler)
 */
export async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = req.userId!;

  // Primary: app_metadata.role (not user-writable)
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (authUser?.user?.app_metadata?.role === "admin") {
    next();
    return;
  }

  // Fallback: profiles.role via service-role client (ignores RLS)
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (!profile || profile.role !== "admin") {
    res.status(403).json({ error: "Admin access required" });
    return;
  }
  next();
}
