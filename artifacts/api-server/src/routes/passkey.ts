/**
 * Passkey (WebAuthn) authentication routes.
 *
 * ## Why custom WebAuthn instead of Supabase-native passkey methods?
 *   supabase.auth.signInWithPasskey() / enrollPasskey() are NOT available in
 *   @supabase/supabase-js v2.104.x (the installed version). The Supabase JS
 *   client has no built-in WebAuthn API as of this version. This custom
 *   implementation using @simplewebauthn/server is the correct approach for
 *   this SDK version. Credentials are stored in Replit KV (no SQL migration
 *   needed). After verification, a Supabase magic-link token is generated
 *   server-side and exchanged client-side via supabase.auth.verifyOtp().
 *
 * ## Supabase Dashboard setup required for Google OAuth:
 *   Authentication → Providers → Google → enable, paste Client ID + Secret
 *   Authentication → URL Configuration → add your app's URL to "Redirect URLs"
 *
 * ## Passkeys work out of the box — no Supabase config needed.
 *
 * ## Environment:
 *   WEBAUTHN_RP_ID   — optional; defaults to domain extracted from Origin header
 *   WEBAUTHN_RP_NAME — optional display name (default "NestNutrin")
 */
import { Router, Request, Response } from "express";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
  AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth";
import { supabaseAdmin } from "../lib/supabase";
import {
  saveCredential,
  getCredential,
  updateCredentialCounter,
  getUserCredentials,
  deleteCredential,
  saveChallenge,
  getAndDeleteChallenge,
} from "../lib/passkeyStore";

const router = Router();

/**
 * WebAuthn trust configuration — all values are read from env vars at startup.
 * Defaults are appropriate for localhost development only.
 * For any deployed environment set WEBAUTHN_RP_ID and WEBAUTHN_ORIGINS:
 *   WEBAUTHN_RP_ID    = the effective domain, e.g. abc123.replit.dev
 *   WEBAUTHN_ORIGINS  = comma-separated allowed origins,
 *                       e.g. https://abc123.replit.dev,https://myapp.replit.app
 */
const REPLIT_DEV_DOMAIN = process.env["REPLIT_DEV_DOMAIN"] ?? "";
const REPLIT_DOMAINS = (process.env["REPLIT_DOMAINS"] ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// Custom domains and any explicitly allowed extras
const EXTRA_DOMAINS = (process.env["WEBAUTHN_EXTRA_DOMAINS"] ?? "nestnutrin.com,www.nestnutrin.com")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// All hostnames this server will accept as valid WebAuthn relying-party IDs.
const ALLOWED_HOSTS: string[] = process.env["WEBAUTHN_RP_IDS"]
  ? process.env["WEBAUTHN_RP_IDS"].split(",").map((s) => s.trim())
  : [
      ...(REPLIT_DEV_DOMAIN ? [REPLIT_DEV_DOMAIN] : []),
      ...REPLIT_DOMAINS,
      ...EXTRA_DOMAINS,
      "localhost",
    ];

const ALLOWED_ORIGINS: string[] = process.env["WEBAUTHN_ORIGINS"]
  ? process.env["WEBAUTHN_ORIGINS"].split(",").map((s) => s.trim())
  : [
      ...ALLOWED_HOSTS.flatMap((h) =>
        h === "localhost"
          ? ["http://localhost", "https://localhost", "http://localhost:80", "http://localhost:3000", "http://localhost:5173", "http://localhost:4173"]
          : [`https://${h}`, `http://${h}`],
      ),
    ];

const RP_NAME = process.env["WEBAUTHN_RP_NAME"] ?? "NestNutrin";

console.log("[passkey] ALLOWED_HOSTS =", ALLOWED_HOSTS);
console.log("[passkey] ALLOWED_ORIGINS =", ALLOWED_ORIGINS);

/**
 * Per-request: derive the RP ID and origin from the actual Origin header.
 * The hostname must be in the allowed-hosts list. This lets the same server
 * handle WebAuthn for multiple domains (Replit dev, .replit.app, custom domain).
 */
function getRpContext(req: Request): { rpID: string; origin: string } {
  const requestOrigin = req.headers.origin ?? "";
  if (!requestOrigin) {
    throw Object.assign(new Error("Missing Origin header"), { status: 400 });
  }
  let host: string;
  try {
    host = new URL(requestOrigin).hostname;
  } catch {
    throw Object.assign(new Error("Invalid Origin header"), { status: 400 });
  }
  if (!ALLOWED_HOSTS.includes(host)) {
    throw Object.assign(new Error(`Origin not allowed: ${host}`), { status: 400 });
  }
  return { rpID: host, origin: requestOrigin };
}

function getVerifiedOrigin(req: Request): string {
  return getRpContext(req).origin;
}

router.post(
  "/auth/passkey/authenticate-options",
  async (req: Request, res: Response): Promise<void> => {
    let rpID: string;
    try {
      rpID = getRpContext(req).rpID;
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
    });

    await saveChallenge(options.challenge, {
      challenge: options.challenge,
      createdAt: Date.now(),
    });

    res.json(options);
  },
);

router.post(
  "/auth/passkey/authenticate-verify",
  async (req: Request, res: Response): Promise<void> => {
    let origin: string;
    let rpID: string;
    try {
      const ctx = getRpContext(req);
      origin = ctx.origin;
      rpID = ctx.rpID;
    } catch {
      res.status(400).json({ error: "Origin not allowed" });
      return;
    }
    const body = req.body as AuthenticationResponseJSON;

    const challenge = body.response?.clientDataJSON
      ? JSON.parse(
          Buffer.from(body.response.clientDataJSON, "base64url").toString(),
        ).challenge as string
      : null;

    if (!challenge) {
      res.status(400).json({ error: "Missing challenge" });
      return;
    }

    const storedChallenge = await getAndDeleteChallenge(challenge);
    if (!storedChallenge) {
      res.status(400).json({ error: "Invalid or expired challenge" });
      return;
    }

    const credentialId = body.id;
    const storedCred = await getCredential(credentialId);
    if (!storedCred) {
      res
        .status(404)
        .json({ error: "Passkey not found. Please sign in with Google first, then enroll a passkey from your profile." });
      return;
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: body,
        expectedChallenge: storedChallenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: credentialId,
          publicKey: Buffer.from(storedCred.publicKey, "base64url"),
          counter: storedCred.counter,
          transports: storedCred.transports as AuthenticatorTransportFuture[],
        },
      });
    } catch (err) {
      res
        .status(400)
        .json({ error: "Passkey verification failed. Please try again." });
      return;
    }

    if (!verification.verified) {
      res.status(400).json({ error: "Passkey verification failed" });
      return;
    }

    await updateCredentialCounter(
      credentialId,
      verification.authenticationInfo.newCounter,
    );

    const { data: linkData, error: linkError } =
      await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: storedCred.email,
      });

    if (linkError || !linkData?.properties?.hashed_token) {
      res
        .status(500)
        .json({ error: "Failed to create session. Please try again." });
      return;
    }

    res.json({ tokenHash: linkData.properties.hashed_token });
  },
);

router.post(
  "/auth/passkey/register-options",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    let rpID: string;
    try {
      rpID = getRpContext(req).rpID;
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
      return;
    }

    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (!authUser?.user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const email = authUser.user.email ?? "";
    const displayName =
      authUser.user.user_metadata?.full_name ??
      authUser.user.user_metadata?.name ??
      email;

    const existingCreds = await getUserCredentials(userId);

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userID: new TextEncoder().encode(userId),
      userName: email,
      userDisplayName: displayName,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      excludeCredentials: existingCreds.map((c) => ({
        id: c.id,
        transports: c.transports as AuthenticatorTransportFuture[],
      })),
    });

    await saveChallenge(options.challenge, {
      challenge: options.challenge,
      userId,
      createdAt: Date.now(),
    });

    res.json(options);
  },
);

router.post(
  "/auth/passkey/register-verify",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    let origin: string;
    let rpID: string;
    try {
      const ctx = getRpContext(req);
      origin = ctx.origin;
      rpID = ctx.rpID;
    } catch {
      res.status(400).json({ error: "Origin not allowed" });
      return;
    }
    const userId = req.userId!;
    const body = req.body as RegistrationResponseJSON;

    const challenge = body.response?.clientDataJSON
      ? JSON.parse(
          Buffer.from(body.response.clientDataJSON, "base64url").toString(),
        ).challenge as string
      : null;

    if (!challenge) {
      res.status(400).json({ error: "Missing challenge" });
      return;
    }

    const storedChallenge = await getAndDeleteChallenge(challenge);
    if (!storedChallenge || storedChallenge.userId !== userId) {
      res.status(400).json({ error: "Invalid or expired challenge" });
      return;
    }

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body,
        expectedChallenge: storedChallenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
      });
    } catch (err) {
      res
        .status(400)
        .json({ error: "Registration verification failed. Please try again." });
      return;
    }

    if (!verification.verified || !verification.registrationInfo) {
      res.status(400).json({ error: "Registration failed" });
      return;
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(userId);
    const email = authUser?.user?.email ?? "";

    await saveCredential(credential.id, {
      userId,
      email,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: (credential.transports ?? []) as string[],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      createdAt: new Date().toISOString(),
    });

    res.json({ success: true });
  },
);

router.get(
  "/auth/passkey/credentials",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const creds = await getUserCredentials(userId);
    res.json(
      creds.map(({ id, createdAt, deviceType, backedUp, transports }) => ({
        id,
        createdAt,
        deviceType,
        backedUp,
        transports,
      })),
    );
  },
);

router.delete(
  "/auth/passkey/credentials/:id",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    const userId = req.userId!;
    const credentialId = String(req.params["id"]);

    // Verify ownership before deleting — prevents cross-user deletion
    const cred = await getCredential(credentialId);
    if (!cred || cred.userId !== userId) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await deleteCredential(credentialId, userId);
    res.json({ success: true });
  },
);

export default router;
