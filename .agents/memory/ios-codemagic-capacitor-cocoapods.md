---
name: iOS Codemagic build (Capacitor + ML Kit needs CocoaPods, not SPM)
description: Why NestNutrin's iOS platform must use CocoaPods (not Swift Package Manager) and how the conversion is done.
---

NestNutrin's iOS uses `@capacitor-mlkit/barcode-scanning`, which is **CocoaPods-only**:
its podspec depends on `GoogleMLKit/BarcodeScanning` and ships **no `Package.swift`**.
Google's ML Kit has no SPM distribution.

**Hard rule:** the Capacitor iOS platform must be **CocoaPods**, never Swift Package
Manager. SPM and CocoaPods are mutually exclusive in Capacitor. If the iOS project is
SPM (`ios/App/CapApp-SPM/Package.swift` present, no `Podfile`), then `cap sync` cannot
add the barcode plugin and **never generates a Podfile** — so any `pod install` step
fails with "No Podfile found". That was the real cause of the recurring Codemagic
failure (it was NOT a step-ordering or Codemagic-UI-config issue).

**Detecting which manager is active:** Capacitor's CLI returns 'SPM' if
`ios/App/CapApp-SPM` exists; otherwise CocoaPods (Podfile present). So presence of
CapApp-SPM = SPM mode.

**Converting SPM -> CocoaPods (done from Linux; pod install runs later on the Mac):**
1. Back up `ios/`, build web (`build:native`).
2. `rm -rf ios && pnpm exec cap add ios --packagemanager Cocoapods` (pod install is
   skipped on Linux — that's fine; it scaffolds Podfile + App.xcworkspace).
3. Re-apply what regen wipes: `App.entitlements` (Apple Sign-In) + `CODE_SIGN_ENTITLEMENTS`
   in both pbxproj configs; Info.plist permission strings + CFBundleDisplayName; version
   numbers (MARKETING_VERSION / CURRENT_PROJECT_VERSION); custom `Assets.xcassets`
   (icons/splash — restore from backup since `cap:assets`/sharp breaks on Node 24);
   `App.xcworkspace/contents.xcworkspacedata` referencing App.xcodeproj + Pods/Pods.xcodeproj.
4. `cap sync ios`; confirm Podfile lists the plugin pods.
5. Deployment target: set Podfile `platform :ios` AND pbxproj `IPHONEOS_DEPLOYMENT_TARGET`
   to **15.5** (NOT 15.0). The plugin podspec misleadingly says 15.0, but its README
   requires 15.5 and `GoogleMLKit/BarcodeScanning ~> 8.0.0` fails pod install at 15.0
   with "required a higher minimum deployment target". Trust the README, not the podspec.

**Build rules that must hold:** build IPA from the **`.xcworkspace`**, never the bare
`.xcodeproj`, or the pods don't link. Commit `Podfile` + `App.xcworkspace`; keep
`App/Pods` and `App/App/public` gitignored (regenerated in CI). `Podfile.lock` is
created on the first Mac build and can be committed afterward for reproducibility.
