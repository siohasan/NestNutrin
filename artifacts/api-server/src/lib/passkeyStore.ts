import { supabaseAdmin } from "./supabase";

/**
 * Passkey (WebAuthn) storage backed by Supabase.
 *
 * Previously this used @replit/database, which only works inside the Replit
 * runtime. It now uses two Postgres tables (passkey_credentials,
 * passkey_challenges) accessed via the service-role client so it runs anywhere
 * — local dev, Vercel serverless, or any host. Function signatures are
 * unchanged so the passkey routes need no edits.
 */

export interface StoredCredential {
  userId: string;
  email: string;
  publicKey: string;
  counter: number;
  transports: string[];
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
}

export interface StoredChallenge {
  challenge: string;
  userId?: string;
  createdAt: number;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;

interface CredentialRow {
  credential_id: string;
  user_id: string;
  email: string;
  public_key: string;
  counter: number | string;
  transports: string[] | null;
  device_type: string | null;
  backed_up: boolean;
  created_at: string;
}

function rowToCredential(row: CredentialRow): StoredCredential {
  return {
    userId: row.user_id,
    email: row.email,
    publicKey: row.public_key,
    counter: Number(row.counter) || 0,
    transports: row.transports ?? [],
    deviceType: row.device_type ?? "",
    backedUp: row.backed_up,
    createdAt: row.created_at,
  };
}

export async function saveCredential(
  credentialId: string,
  data: StoredCredential,
): Promise<void> {
  const { error } = await supabaseAdmin.from("passkey_credentials").upsert(
    {
      credential_id: credentialId,
      user_id: data.userId,
      email: data.email,
      public_key: data.publicKey,
      counter: data.counter,
      transports: data.transports,
      device_type: data.deviceType,
      backed_up: data.backedUp,
      created_at: data.createdAt,
    },
    { onConflict: "credential_id" },
  );
  if (error) throw new Error(`saveCredential failed: ${error.message}`);
}

export async function getCredential(
  credentialId: string,
): Promise<StoredCredential | null> {
  const { data, error } = await supabaseAdmin
    .from("passkey_credentials")
    .select("*")
    .eq("credential_id", credentialId)
    .maybeSingle();
  if (error) throw new Error(`getCredential failed: ${error.message}`);
  return data ? rowToCredential(data as CredentialRow) : null;
}

export async function updateCredentialCounter(
  credentialId: string,
  counter: number,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("passkey_credentials")
    .update({ counter })
    .eq("credential_id", credentialId);
  if (error) throw new Error(`updateCredentialCounter failed: ${error.message}`);
}

export async function getUserCredentialIds(userId: string): Promise<string[]> {
  const { data, error } = await supabaseAdmin
    .from("passkey_credentials")
    .select("credential_id")
    .eq("user_id", userId);
  if (error) throw new Error(`getUserCredentialIds failed: ${error.message}`);
  return (data ?? []).map((r) => (r as { credential_id: string }).credential_id);
}

export async function getUserCredentials(
  userId: string,
): Promise<Array<{ id: string } & StoredCredential>> {
  const { data, error } = await supabaseAdmin
    .from("passkey_credentials")
    .select("*")
    .eq("user_id", userId);
  if (error) throw new Error(`getUserCredentials failed: ${error.message}`);
  return (data ?? []).map((row) => {
    const r = row as CredentialRow;
    return { id: r.credential_id, ...rowToCredential(r) };
  });
}

export async function deleteCredential(
  credentialId: string,
  userId: string,
): Promise<void> {
  const { error } = await supabaseAdmin
    .from("passkey_credentials")
    .delete()
    .eq("credential_id", credentialId)
    .eq("user_id", userId);
  if (error) throw new Error(`deleteCredential failed: ${error.message}`);
}

export async function saveChallenge(
  challengeKey: string,
  data: StoredChallenge,
): Promise<void> {
  const { error } = await supabaseAdmin.from("passkey_challenges").upsert(
    {
      challenge_key: challengeKey,
      challenge: data.challenge,
      user_id: data.userId ?? null,
      created_at: new Date(data.createdAt).toISOString(),
    },
    { onConflict: "challenge_key" },
  );
  if (error) throw new Error(`saveChallenge failed: ${error.message}`);
}

export async function getAndDeleteChallenge(
  challengeKey: string,
): Promise<StoredChallenge | null> {
  const { data, error } = await supabaseAdmin
    .from("passkey_challenges")
    .select("*")
    .eq("challenge_key", challengeKey)
    .maybeSingle();
  if (error) throw new Error(`getAndDeleteChallenge failed: ${error.message}`);
  if (!data) return null;

  const row = data as {
    challenge: string;
    user_id: string | null;
    created_at: string;
  };

  // One-time use: delete regardless of expiry outcome.
  await supabaseAdmin
    .from("passkey_challenges")
    .delete()
    .eq("challenge_key", challengeKey);

  const createdAt = new Date(row.created_at).getTime();
  if (Date.now() - createdAt > CHALLENGE_TTL_MS) return null;

  return {
    challenge: row.challenge,
    userId: row.user_id ?? undefined,
    createdAt,
  };
}
