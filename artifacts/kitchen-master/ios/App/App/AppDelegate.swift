import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    // Skip the first activation (cold launch) so the resume-recovery probe below
    // doesn't fire before React has mounted.
    private var didBecomeActiveOnce = false

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Native recovery for the iOS "blank screen after resume" bug. When iOS
        // discards the WKWebView's content process while backgrounded, the page
        // goes blank (white in light mode, black in dark mode) and the JS context
        // is DEAD — so JS-side resume handlers can't run, and only a hard close
        // fixed it. From native we probe the web view: if JavaScript is
        // unresponsive (error) or React's root rendered nothing, reload to repaint.
        guard didBecomeActiveOnce else {
            didBecomeActiveOnce = true
            return
        }
        let root = window?.rootViewController
            ?? UIApplication.shared.windows.first?.rootViewController
        guard let webView = (root as? CAPBridgeViewController)?.webView else { return }
        let probe = "(document.getElementById('root') && document.getElementById('root').childElementCount) || 0"
        webView.evaluateJavaScript(probe) { result, error in
            let count = (result as? Int) ?? 0
            if error != nil || count == 0 {
                webView.reload()
            }
        }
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
