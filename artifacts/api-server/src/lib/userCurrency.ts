// Shared currency resolution from the account's country. Previously duplicated
// in routes/nutritionPulse.ts and routes/shopping.ts; keep them in sync here so
// every cost/price path (Nutrition Pulse, Smart Shopping, provision lists)
// labels money the same way. UAE/GCC → AED, US → USD, otherwise INR.
import { supabaseAdmin } from "./supabase";

export function currencyForCountry(country: string | null | undefined): string {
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

/** Resolve the account's display/price currency from its country metadata. */
export async function getUserCurrency(userId: string): Promise<string> {
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    return currencyForCountry(
      (data?.user?.user_metadata?.country as string | undefined) ?? null,
    );
  } catch {
    return "INR";
  }
}
