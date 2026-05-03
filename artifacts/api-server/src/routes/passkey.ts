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

const RP_ID =
  process.env["WEBAUTHN_RP_ID"] ??
  REPLIT_DEV_DOMAIN ??
  REPLIT_DOMAINS[0] ??
  "localhost";

const ALLOWED_ORIGINS: string[] = process.env["WEBAUTHN_ORIGINS"]
  ? process.env["WEBAUTHN_ORIGINS"].split(",").map((s) => s.trim())
  : [
      // Replit dev/deploy domains (auto-detected from env)
      ...(REPLIT_DEV_DOMAIN ? [`https://${REPLIT_DEV_DOMAIN}`] : []),
      ...REPLIT_DOMAINS.map((d) => `https://${d}`),
      // localhost variants for local development
      "http://localhost",
      "https://localhost",
      "http://localhost:80",
      "http://localhost:3000",
      "http://localhost:5173",
      "http://localhost:4173",
    ];
const RP_NAME = process.env["WEBAUTHN_RP_NAME"] ?? "NestNutrin";

console.log("[passkey] RP_ID =", RP_ID, "ALLOWED_ORIGINS =", ALLOWED_ORIGINS);

/**
 * Returns the verified rpID and the validated origin for this request.
 * Throws 400 if the request origin is not in the configured allowlist.
 * Trust comes from env-configured constants, NOT from request headers.
 */
function getVerifiedOrigin(req: Request): string {
  const requestOrigin = req.headers.origin ?? "";
  if (!ALLOWED_ORIGINS.includes(requestOrigin)) {
    throw Object.assign(new Error("Origin not allowed"), { status: 400 });
  }
  return requestOrigin;
}

router.post(
  "/auth/passkey/authenticate-options",
  async (req: Request, res: Response): Promise<void> => {
    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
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
    try {
      origin = getVerifiedOrigin(req);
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
        expectedRPID: RP_ID,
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
      rpID: RP_ID,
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
    try {
      origin = getVerifiedOrigin(req);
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
        expectedRPID: RP_ID,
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
