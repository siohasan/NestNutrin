# iOS Auth Setup — Sign in with Apple + Email Login

These steps are required **once** before the next iOS build will pass Apple review. Code is already in place; this is dashboard configuration only.

## 1) Apple Developer Portal (5 min)

1. Go to <https://developer.apple.com/account/resources/identifiers/list>
2. Click **App ID** `com.nestnutrin.app`
3. Scroll to **Capabilities** → tick **Sign In with Apple** → **Save**
4. Go to **Identifiers** → **Services IDs** → **+** → register a new Services ID
   - Description: `NestNutrin Web Auth`
   - Identifier: `com.nestnutrin.app.web` (this is what Supabase will use)
   - Tick **Sign In with Apple** → **Configure**:
     - Primary App ID: `com.nestnutrin.app`
     - Domains: your Supabase project hostname (e.g. `xxxxx.supabase.co`)
     - Return URLs: `https://xxxxx.supabase.co/auth/v1/callback`
   - **Save** → **Continue** → **Register**
5. Go to **Keys** → **+** → name it `NestNutrin Apple Sign In Key`
   - Tick **Sign In with Apple** → **Configure** → pick `com.nestnutrin.app` as Primary App ID → **Save**
   - **Continue** → **Register** → **Download** the `.p8` file (you can only download once — save it safely)
   - Note the **Key ID** (10-character string) and your **Team ID** (top-right of developer portal)

## 2) Supabase Dashboard (3 min)

Go to your Supabase project → **Authentication → Providers**.

### Apple
- Toggle **Apple** ON
- Paste:
  - **Services ID**: `com.nestnutrin.app.web`
  - **Team ID**: (from Apple Developer portal)
  - **Key ID**: (from the `.p8` key you just made)
  - **Secret Key**: paste the entire contents of the `.p8` file (including the `-----BEGIN PRIVATE KEY-----` lines)
- **Save**

### Email
- Toggle **Email** ON (likely already on by default)
- Under **Email Auth**: turn **OFF** "Confirm email" temporarily — so the review account works without you needing to click a confirmation link. You can turn it back on after Apple approves.
- **Save**

## 3) Create the App Review account (2 min)

Supabase → **Authentication → Users → Add user → Create new user**
- Email: `appreview@nestnutrin.com` (or any address you own)
- Password: pick a strong one, e.g. `NestReview2025!Demo`
- Tick **Auto Confirm User** ✅
- **Create user**

Then open the deployed app (or the next TestFlight build) and sign in once with these credentials so a household / profile row gets created. Add 2-3 sample meals so reviewers see a populated UI.

## 4) Trigger the iOS build

After Apple Developer + Supabase are configured:

```bash
git add . && git commit -m "ios: add Sign in with Apple + email auth (v2.2 build 4)" && git push
```

Then Codemagic → **Start new build**. The new IPA will have:
- Version 2.2, build 4
- Sign in with Apple capability enabled (entitlements file)
- Apple button on login screen (native sheet on iOS, OAuth on web)
- Email/password form

## 5) Fill App Review Information in App Store Connect

Go to <https://appstoreconnect.apple.com/apps/6773422151/testflight/test-info>:
- **Sign-In Information** → Sign-in required ✅
  - User name: `appreview@nestnutrin.com`
  - Password: `NestReview2025!Demo`
- **Beta App Information** → Feedback Email: your email
- **Beta App Review Information** → your name, phone, email
- **Notes** (optional): *"Try 'Sign in with email' using the credentials above. NestNutrin is a meal planner for Indian families — the Planner and Pantry tabs have the main flows."*

Save → assign build #4 to **Internal Testers** → done.

## Why all this?

**App Store Guideline 4.8** requires Sign in with Apple whenever any other third-party login (like Google) is offered. Email/password is added so Apple's reviewers can log in reliably without depending on Google's anti-abuse systems blocking them.

---

## Apple Client Secret JWT — Rotation (every 6 months)

Apple OAuth secrets expire after max 6 months. To regenerate the Supabase `Secret Key (for OAuth)`:

```bash
node .local/scripts/generate-apple-jwt.mjs U7Z9C689Q9 A87F92K8FR com.nestnutrin.app.web .local/secrets/apple.p8
```

- Team ID: `U7Z9C689Q9`
- Key ID: `A87F92K8FR`
- Services ID: `com.nestnutrin.app.web`
- `.p8` file: `.local/secrets/apple.p8` (gitignored — back this up separately, Apple does not let you re-download it)

Paste the script output into Supabase → Authentication → Providers → Apple → Secret Key (for OAuth) → Save.

**Current JWT expires: 2026-11-27**. Set a calendar reminder.

### If the .p8 is ever lost or compromised
1. Apple Developer → Keys → revoke the old key
2. Create a new key (Sign In with Apple capability, primary App ID `com.nestnutrin.app`)
3. Download the new `.p8`, save it to `.local/secrets/apple.p8` (overwrite)
4. Update the **Key ID** argument in the rotation command above
5. Generate new JWT, paste into Supabase → Save
