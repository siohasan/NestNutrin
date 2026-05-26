# Publishing NestNutrin to the App Store & Google Play

Your project is now wrapped with **Capacitor** — a tool that bundles your web app inside real native iOS and Android apps. Native projects have been created at:

- `artifacts/kitchen-master/ios/`
- `artifacts/kitchen-master/android/`

This guide assumes you have a Mac (for iOS) and basic familiarity with following step-by-step instructions.

---

## ⚙️ One-time setup on your Mac

1. **Install tools** (each is a one-time install):
   - **Xcode** — from the Mac App Store (large download).
   - **Node.js 20+** — https://nodejs.org
   - **pnpm** — open Terminal and run: `npm install -g pnpm`
   - **CocoaPods** — Terminal: `sudo gem install cocoapods`
   - **Android Studio** — https://developer.android.com/studio (for the Android build).
   - **Java JDK 17** — Android Studio installs this automatically.

2. **Clone your Replit project to your Mac.** From your Replit project page → Git → copy the URL, then in Terminal:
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

## ⚠️ Things I cannot do for you

- Sign and upload the build (needs your Apple ID + Mac).
- Pay the $99 + $25 fees.
- Take screenshots on your real devices.
- Host the privacy policy page.
- Respond to App Review reject letters (those land in your email).

Everything else — code, configs, icons, native projects — is ready in this repo. Ping me if any step blocks you.
