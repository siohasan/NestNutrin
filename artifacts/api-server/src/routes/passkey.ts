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
 *   WEBAUTHN_RP_NAME — optional display name (default "Kitchen Master")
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
  getUserCredentials,
  deleteCredential,
  saveChallenge,
  getAndDeleteChallenge,
} from "../lib/passkeyStore";

const router = Router();

function getRpIdAndOrigin(req: Request): { rpID: string; origin: string } {
  const envRpId = process.env["WEBAUTHN_RP_ID"];
  const rawOrigin = req.headers.origin ?? req.headers.host ?? "localhost";

  let origin: string;
  let rpID: string;

  try {
    const url = rawOrigin.startsWith("http")
      ? new URL(rawOrigin)
      : new URL(`https://${rawOrigin}`);
    origin = url.origin;
    rpID = envRpId ?? url.hostname;
  } catch {
    origin = `https://localhost`;
    rpID = envRpId ?? "localhost";
  }

  return { rpID, origin };
}

const RP_NAME = process.env["WEBAUTHN_RP_NAME"] ?? "Kitchen Master";

router.post(
  "/auth/passkey/authenticate-options",
  async (req: Request, res: Response): Promise<void> => {
    const { rpID } = getRpIdAndOrigin(req);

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
    const { rpID, origin } = getRpIdAndOrigin(req);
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

    await import("../lib/passkeyStore").then(({ updateCredentialCounter }) =>
      updateCredentialCounter(
        credentialId,
        verification.authenticationInfo.newCounter,
      ),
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
    const { rpID } = getRpIdAndOrigin(req);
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
    const { rpID, origin } = getRpIdAndOrigin(req);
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
