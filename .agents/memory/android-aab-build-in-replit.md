---
name: Android AAB build in Replit sandbox
description: How to build a signed Android App Bundle (.aab) for NestNutrin/Capacitor inside the Replit container, and the environment quirks that block it.
---

Building a signed release `.aab` locally in the Replit sandbox works, but four environment quirks fight you:

**1. Android SDK is NOT installed.** `replit.nix` only ships `android-tools` (adb/platform-tools), not the build SDK. Install it manually:
- Download `commandlinetools-linux-<ver>_latest.zip` from `dl.google.com` (note: filename is `commandlinetools-`, NOT `commandline-tools-`). Find current `<ver>` in `repository2-1.xml`/`repository2-3.xml`.
- `unzip` is not available — extract with Python `zipfile`, then `chmod -R +x cmdline-tools/latest/bin` (zipfile loses the exec bit).
- `sdkmanager --licenses` (yes |) then install `platform-tools "platforms;android-36" "build-tools;36.0.0"` (match `variables.gradle` compileSdk).
- Put SDK at `/home/runner/android-sdk` and set `android/local.properties` `sdk.dir` to it.

**2. services.gradle.org is throttled (~2 KB/s); Maven repos are fast (>8 MB/s).** So the Gradle *wrapper* download stalls forever. Fix: use the system Gradle (`pkgs.gradle`, e.g. 8.14.2) invoked as `gradle` directly, ignoring the wrapper. AGP 8.13 accepts 8.14.x.

**3. Gradle forks a "single-use daemon" + detached processes get reaped between tool calls.** Two-part fix:
- Avoid the fork by starting the launcher JVM with memory matching `gradle.properties` `org.gradle.jvmargs`: `export GRADLE_OPTS="-Xmx1536m"`. Then it's ONE process.
- Run it foreground time-boxed with `timeout -s KILL 115 gradle ...` (Gradle traps SIGTERM, so SIGKILL). The dependency cache + incremental task state persist on disk, so repeated passes converge to BUILD SUCCESSFUL.

**4. `lintVitalRelease` (pulled in by `bundleRelease`) is slow and eats the time-box.** Exclude it: `gradle bundleRelease -x lintVitalRelease -x lintVitalAnalyzeRelease`.

**Signing:** keystore at `.local/keystores/nestnutrin.jks` (alias `nestnutrin`). `app/build.gradle` release signingConfig reads env `NESTNUTRIN_KEYSTORE` / `_PASSWORD` / `NESTNUTRIN_KEY_ALIAS` / `NESTNUTRIN_KEY_PASSWORD` with hardcoded fallbacks. Point `NESTNUTRIN_KEYSTORE` at the absolute `.local` path. Verify with `jarsigner -verify <aab>`.
**Why:** the hardcoded signing passwords in build.gradle are a real secret-exposure risk flagged in review — prefer env/secrets, treat committed keystore+password as compromised if this ever ships publicly.

**Version bump:** Play needs a unique increasing `versionCode`. Bump `versionCode` + `versionName` in `app/build.gradle defaultConfig`, then `cap sync android`, then build. Output: `android/app/build/outputs/bundle/release/app-release.aab`.
