# Publishing NestNutrin to the App Store & Google Play

Your project is now wrapped with **Capacitor** — a tool that bundles your web app inside real native iOS and Android apps. Native projects have been created at:

- `artifacts/kitchen-master/ios/`
- `artifacts/kitchen-master/android/`

> **🪟 On Windows?** Android builds work natively on Windows with Android Studio. For iOS, Apple requires macOS — but you don't need to buy a Mac. See the **"iOS from Windows — Codemagic"** section near the bottom for the easiest path (free cloud builds, no Mac needed).

---

## ⚙️ One-time setup on your computer

**On Windows** install these (skip Xcode/CocoaPods — those are Mac-only):
- **Node.js 20+** — https://nodejs.org
- **pnpm** — open PowerShell and run: `npm install -g pnpm`
- **Git** — https://git-scm.com
- **Android Studio** — https://developer.android.com/studio (handles the Java JDK automatically).

**On Mac** install these:
- **Xcode** — from the Mac App Store (large download).
- **Node.js 20+** — https://nodejs.org
- **pnpm** — Terminal: `npm install -g pnpm`
- **CocoaPods** — Terminal: `sudo gem install cocoapods`
- **Android Studio** — https://developer.android.com/studio (for Android).

2. **Clone your Replit project to your computer.** From your Replit project page → Git → copy the URL, then in Terminal/PowerShell:
   ```bash
   git clone <your-repl-git-url> nestnutrin
   cd nestnutrin
   pnpm install
   ```

3. **Set the backend URL.** Create a file `artifacts/kitchen-master/.env.production` containing:
   ```
   VITE_API_BASE_URL=https://YOUR-DEPLOYED-APP.replit.app
   VITE_SUPABASE_URL=https://YOUR-SUPABASE-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
   (Same values as in your Replit Secrets. The native app needs them baked in at build time.)

4. **Generate proper app icons and splash screens** (one-time, takes 30 seconds):
   ```bash
   cd artifacts/kitchen-master
   pnpm cap:assets
   ```
   This creates all required sizes from `assets/icon.png` and `assets/splash.png`.

---

## 📱 Build & test iOS

```bash
cd artifacts/kitchen-master
pnpm cap:ios
```

This builds the web app, syncs it into the iOS project, and opens it in Xcode. Then in Xcode:

1. Top bar → choose a simulator (e.g. "iPhone 15") → click ▶️ Run. App launches in the simulator.
2. To test on a real iPhone: plug it in, select it from the device list, click ▶️.

---

## 🤖 Build & test Android

```bash
pnpm cap:android
```

Opens Android Studio. Then:

1. Wait for Gradle sync to finish (1–2 minutes the first time).
2. Top bar → choose an emulator or plug in a phone → click ▶️ Run.

---

## 🍎 Submit to Apple App Store

**Pre-flight (do these once):**

- Sign in at https://developer.apple.com with your $99 Developer account.
- At https://appstoreconnect.apple.com → My Apps → ➕ → **New App**.
  - Platform: **iOS**
  - Bundle ID: `com.nestnutrin.app` (must match `capacitor.config.ts`)
  - Name: **NestNutrin**
  - SKU: anything, e.g. `nestnutrin-001`

**Build & upload:**

1. In Xcode, top bar → choose **"Any iOS Device (arm64)"** (not a simulator).
2. Menu → **Product → Archive**. Wait 2–5 min.
3. Organizer window opens → click **Distribute App → App Store Connect → Upload**.
4. Follow prompts (Xcode handles signing automatically with your Developer account).
5. After ~10 min, the build appears in App Store Connect → your app → **TestFlight** tab. You can test it on your iPhone via the TestFlight app.

**Submit for review:**

1. In App Store Connect → your app → **App Store** tab.
2. Fill in:
   - **Description** — what NestNutrin does
   - **Keywords** — `meal planner, recipe, nutrition, kitchen`
   - **Screenshots** — required sizes: 6.7" (iPhone 15 Pro Max) and 6.5" (iPhone 11 Pro Max). Take them in the iOS simulator (`File → New Screen Shot`).
   - **Privacy Policy URL** — you must host one (see template below).
   - **Support URL** — can be your email or a simple landing page.
   - **Age rating** — answer the questionnaire (likely 4+).
3. Select the build you uploaded.
4. Click **Submit for Review**. Apple takes 1–3 days. They may reject — common reasons: missing privacy policy, login required without test account, broken features. Address feedback and resubmit.

---

## 🤖 Submit to Google Play Store

**One-time:**
- Pay $25 at https://play.google.com/console (lifetime, not yearly).
- Create app → Name: **NestNutrin** → free → category: Health & Fitness.

**Build & upload:**

1. In Android Studio → top menu → **Build → Generate Signed App Bundle / APK → Android App Bundle**.
2. First time: click **Create new** keystore → save the `.jks` file somewhere safe and **back it up** — you can never update your app without it. Write down the passwords.
3. Choose **release** → Finish. Bundle file appears at `android/app/release/app-release.aab`.
4. In Play Console → your app → **Production → Create new release** → upload the `.aab` file.
5. Fill in store listing: short description, full description, screenshots (phone + tablet), app icon (512×512), feature graphic (1024×500), privacy policy URL, content rating questionnaire.
6. **Submit for review**. Google usually approves within 24 hours for first submissions, though new developer accounts can take up to 7 days.

---

## 📝 Privacy policy template

Apple and Google both require a public URL. Quickest path: paste this into a free GitHub Pages site or any static host, customise the contact email:

```
PRIVACY POLICY — NestNutrin

NestNutrin collects the following data to provide its service:
- Email address (for sign-in)
- Profile info you enter (name, age, weight, dietary preferences)
- Kitchen inventory and meal plan history
- Feedback you submit

Data is stored securely on Supabase. We do not sell or share your data.
You can delete your account at any time by emailing nestnutrin@gmail.com.

Contact: nestnutrin@gmail.com
Last updated: <date>
```

---

## 🔁 Updating the app later

After making code changes in Replit:

1. Pull the latest code on your Mac: `git pull`
2. Bump the version in `capacitor.config.ts` and in:
   - iOS: Xcode → app target → General → Version + Build number
   - Android: `android/app/build.gradle` → `versionCode` (increment by 1) and `versionName`
3. Re-run `pnpm cap:ios` or `pnpm cap:android`, then Archive/Generate Bundle and upload as before.

---

## 🪟 iOS from Windows — Codemagic (no Mac needed)

Apple requires macOS to build iOS apps, but **Codemagic** runs the Mac for you in the cloud. Free tier = 500 build minutes/month, more than enough.

**One-time setup:**

1. Push your project to **GitHub** (or GitLab/Bitbucket). In Replit → side panel → Git → "Connect to GitHub" → create a repo.
2. Sign up at https://codemagic.io (sign in with the same GitHub account).
3. Codemagic → Add Application → pick your `nestnutrin` repo → choose **Capacitor / Ionic** workflow when prompted.

**Configure the iOS build:**

1. In Codemagic, open your app → **Workflow Editor** → Build → Platform: **iOS**.
2. **Build for**: `iOS App Store`.
3. **Build script** — replace the default with:
   ```bash
   cd artifacts/kitchen-master
   pnpm install
   pnpm run build:native
   npx cap sync ios
   ```
4. **Xcode project path**: `artifacts/kitchen-master/ios/App/App.xcworkspace`
5. **Scheme**: `App`
6. **Environment variables** tab — add (mark as Secret):
   - `VITE_API_BASE_URL` = your deployed Replit URL
   - `VITE_SUPABASE_URL` = your Supabase URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon key

**Code signing (Apple Developer credentials):**

1. Sign in at https://developer.apple.com → Account → **Keys** → ➕ → name it "Codemagic" → enable **App Store Connect API** → Download the `.p8` file. Note the **Key ID** and **Issuer ID** shown.
2. In Codemagic → Teams → Integrations → **App Store Connect** → paste those three values + upload the `.p8`.
3. Back in your app's workflow → **Distribution** → enable **iOS code signing** → select "App Store Connect API key" → choose the integration → bundle ID `com.nestnutrin.app`.
4. Enable **App Store Connect** publishing → tick "Submit to TestFlight."

**Run the build:**

1. Codemagic → your app → **Start new build** → select the iOS workflow → ▶️ Start.
2. Build takes 10–20 min the first time. When done, the signed `.ipa` is automatically uploaded to TestFlight, where you can test on your iPhone via the TestFlight app and then submit for App Store review.

After this, every code change you push to GitHub can trigger a new build automatically (or manually with a click). You will never touch a Mac.

---

## ⚠️ Things I cannot do for you

- Sign and upload the build (needs your Apple ID + Mac).
- Pay the $99 + $25 fees.
- Take screenshots on your real devices.
- Host the privacy policy page.
- Respond to App Review reject letters (those land in your email).

Everything else — code, configs, icons, native projects — is ready in this repo. Ping me if any step blocks you.
