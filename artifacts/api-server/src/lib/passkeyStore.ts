import Database from "@replit/database";

const db = new Database();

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

const CRED_PREFIX = "passkey:cred:";
const USER_PREFIX = "passkey:user:";
const CHALLENGE_PREFIX = "passkey:challenge:";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

async function dbGet(key: string): Promise<unknown> {
  const result = await db.get(key);
  if (!result.ok) return null;
  return result.value ?? null;
}

async function dbSet(key: string, value: unknown): Promise<void> {
  await db.set(key, value);
}

async function dbDelete(key: string): Promise<void> {
  await db.delete(key);
}

export async function saveCredential(
  credentialId: string,
  data: StoredCredential,
): Promise<void> {
  await dbSet(`${CRED_PREFIX}${credentialId}`, JSON.stringify(data));

  const existing = await getUserCredentialIds(data.userId);
  if (!existing.includes(credentialId)) {
    await dbSet(
      `${USER_PREFIX}${data.userId}`,
      JSON.stringify([...existing, credentialId]),
    );
  }
}

export async function getCredential(
  credentialId: string,
): Promise<StoredCredential | null> {
  const raw = await dbGet(`${CRED_PREFIX}${credentialId}`);
  if (!raw || typeof raw !== "string") return null;
  return JSON.parse(raw) as StoredCredential;
}

export async function updateCredentialCounter(
  credentialId: string,
  counter: number,
): Promise<void> {
  const cred = await getCredential(credentialId);
  if (!cred) return;
  cred.counter = counter;
  await dbSet(`${CRED_PREFIX}${credentialId}`, JSON.stringify(cred));
}

export async function getUserCredentialIds(userId: string): Promise<string[]> {
  const raw = await dbGet(`${USER_PREFIX}${userId}`);
  if (!raw || typeof raw !== "string") return [];
  return JSON.parse(raw) as string[];
}

export async function getUserCredentials(
  userId: string,
): Promise<Array<{ id: string } & StoredCredential>> {
  const ids = await getUserCredentialIds(userId);
  const results: Array<{ id: string } & StoredCredential> = [];
  for (const id of ids) {
    const cred = await getCredential(id);
    if (cred) results.push({ id, ...cred });
  }
  return results;
}

export async function deleteCredential(
  credentialId: string,
  userId: string,
): Promise<void> {
  await dbDelete(`${CRED_PREFIX}${credentialId}`);
  const ids = await getUserCredentialIds(userId);
  await dbSet(
    `${USER_PREFIX}${userId}`,
    JSON.stringify(ids.filter((id) => id !== credentialId)),
  );
}

export async function saveChallenge(
  challengeKey: string,
  data: StoredChallenge,
): Promise<void> {
  await dbSet(
    `${CHALLENGE_PREFIX}${challengeKey}`,
    JSON.stringify(data),
  );
}

export async function getAndDeleteChallenge(
  challengeKey: string,
): Promise<StoredChallenge | null> {
  const raw = await dbGet(`${CHALLENGE_PREFIX}${challengeKey}`);
  if (!raw || typeof raw !== "string") return null;

  await dbDelete(`${CHALLENGE_PREFIX}${challengeKey}`);

  const data = JSON.parse(raw) as StoredChallenge;
  if (Date.now() - data.createdAt > CHALLENGE_TTL_MS) return null;
  return data;
}
