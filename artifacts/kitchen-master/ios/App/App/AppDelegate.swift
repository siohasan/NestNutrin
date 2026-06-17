import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    // When the app was last sent to the background. Used to force a WebView
    // reload on return (see applicationDidBecomeActive). nil until first
    // background, so a cold launch never triggers a reload.
    private var backgroundedAt: Date?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Remember when we backgrounded so the resume handler can decide whether
        // iOS likely purged the WebView while we were away.
        backgroundedAt = Date()
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Native recovery for the iOS "blank screen after resume" bug. When iOS
        // discards the WKWebView's content process while the app is backgrounded,
        // the page goes blank and the JS context is DEAD — so JS-side resume
        // handlers can't run, and only a hard close fixed it. We can't safely
        // probe the dead WebView from JS (the call can hang), so instead: if we
        // were backgrounded long enough that iOS may have purged it, reload the
        // WebView unconditionally. reload() relaunches the content process and
        // re-renders the current route, so the user lands back where they were
        // instead of a white screen. Cold launch is skipped (backgroundedAt nil).
        guard let bg = backgroundedAt else { return }
        backgroundedAt = nil
        guard Date().timeIntervalSince(bg) > 20 else { return }
        let root = window?.rootViewController
            ?? UIApplication.shared.windows.first?.rootViewController
        guard let webView = (root as? CAPBridgeViewController)?.webView else { return }
        webView.reload()
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
