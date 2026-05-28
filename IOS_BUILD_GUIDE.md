# NestNutrin iOS — Build & Submit to App Store (Codemagic)

You're on Windows, so we use **Codemagic** (cloud Mac) to build, sign, and upload the iOS app. Free tier = 500 build minutes/month — plenty for this app.

---

## One-time setup (~30 min)

### 1. Register your bundle ID in Apple Developer

1. https://developer.apple.com/account/resources/identifiers/list
2. Click **+** → App IDs → App → Continue
3. Description: `NestNutrin`
4. Bundle ID (Explicit): `com.nestnutrin.app`
5. Capabilities: leave defaults checked
6. Register

### 2. Create the app in App Store Connect

1. https://appstoreconnect.apple.com/apps → **+** → New App
2. Platform: iOS
3. Name: `NestNutrin`
4. Bundle ID: `com.nestnutrin.app` (from step 1)
5. SKU: `nestnutrin-ios`
6. Create
7. **Copy the "Apple ID" number** shown on the app's page (a 10-digit number like `6450123456`) — you'll need it for Codemagic.

### 3. Generate App Store Connect API Key

1. https://appstoreconnect.apple.com/access/integrations/api
2. **Team Keys** tab → **Generate API Key** (or **+**)
3. Name: `Codemagic`
4. Access: **App Manager**
5. Generate
6. **Download the `.p8` file immediately** — you can only download it once
7. Note the **Key ID** (10 chars) and **Issuer ID** (UUID) shown at the top

### 4. Push this repo to GitHub

In Replit Shell (or via Replit's Git tab):
```bash
git remote add origin https://github.com/<your-username>/nestnutrin.git
git push -u origin main
```

If you don't have a GitHub repo yet:
1. https://github.com/new
2. Name: `nestnutrin`, Private
3. Create (don't add README)
4. Copy the URL and run the commands above

### 5. Connect Codemagic

1. https://codemagic.io/signup → sign in with GitHub
2. Add app → pick your `nestnutrin` repo
3. Project type: **Other** (it'll auto-detect `codemagic.yaml`)

### 6. Add the API key to Codemagic

1. Codemagic → **Teams** → your team → **Integrations** → **Developer Portal** → **App Store Connect**
2. Click **Add key**
3. Name: **`NestNutrin_API_Key`** (exact spelling — `codemagic.yaml` references this)
4. Issuer ID, Key ID, .p8 file from step 3
5. Save

### 7. Update the Apple ID in `codemagic.yaml`

Open `codemagic.yaml` in this Replit and replace:
```yaml
APP_STORE_APPLE_ID: 0000000000
```
with the 10-digit Apple ID you copied in step 2:
```yaml
APP_STORE_APPLE_ID: 6450123456
```
Commit and push:
```bash
git add codemagic.yaml && git commit -m "ios apple id" && git push
```

---

## Run the build

1. Codemagic → your app → **Start new build**
2. Workflow: **NestNutrin iOS — App Store**
3. Branch: `main`
4. Start build

What happens (~15–20 min):
- Installs Node + pnpm + deps
- Builds the web app with the native base path fix
- Runs `cap sync ios`
- Auto-bumps build number (queries TestFlight for the latest, adds +1)
- Auto-creates signing certificate & provisioning profile via the API key
- Builds the signed `.ipa`
- Uploads to TestFlight
- Submits to your **Internal Testers** group

When green, you'll get an email from TestFlight to install on your iPhone via the TestFlight app.

---

## After it's on TestFlight

To promote to the App Store:
1. App Store Connect → NestNutrin → iOS App → **+ Version**
2. Pick the TestFlight build
3. Fill in: screenshots, description, privacy policy URL, app review info
4. Submit for review (typically 24–48h approval)

---

## Future updates

For every code change you want to ship to TestFlight:
1. Push to GitHub
2. Codemagic auto-builds (if triggers are on) or click **Start new build**

The version bumps automatically. Marketing version (`2.1`) is controlled in `artifacts/kitchen-master/ios/App/App.xcodeproj/project.pbxproj` (`MARKETING_VERSION`). Bump it manually when you want a user-visible version change (e.g. to `2.2`).

---

## Troubleshooting

- **"Bundle identifier not found"** → step 1 wasn't done, or wrong bundle ID
- **"No matching profiles found"** → API key doesn't have App Manager role, or wrong integration name in `codemagic.yaml`
- **Build number conflict** → TestFlight build number must be unique; the workflow auto-handles this, but if it fails, manually bump `CURRENT_PROJECT_VERSION` in the pbxproj
- **App icon missing** → see next section

---

## App icon (if missing/wrong)

iOS needs a 1024×1024 PNG with no transparency, no rounded corners. You already have one prepared at `attached_assets/NestNutrin_AppIcon_1024_badge.png`.

Easiest method (do once on a Mac, or ask me to generate the icon set):
1. Drop the 1024×1024 PNG into https://www.appicon.co/
2. Download the iOS set
3. Replace `artifacts/kitchen-master/ios/App/App/Assets.xcassets/AppIcon.appiconset/` with the generated folder
4. Commit + push, rebuild on Codemagic

Tell me when you're ready and I'll generate the full icon set for you in Replit.
