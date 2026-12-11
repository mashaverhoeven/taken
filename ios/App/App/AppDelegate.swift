import UIKit
import Capacitor
import UserNotifications

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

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
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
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

// MARK: - Rood bolletje op het app-icoon (aantal open taken van vandaag)

/// Laadt de Capacitor-weergave en registreert de badge-plugin.
class TakenViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TakenBadgePlugin())
    }
}

/// Zet het getal op het app-icoon en plant stille meldingen om middernacht,
/// zodat het getal ook klopt op een nieuwe dag als je de app nog niet hebt geopend.
@objc(TakenBadgePlugin)
public class TakenBadgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TakenBadgePlugin"
    public let jsName = "TakenBadge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    private let prefix = "taken-badge-"

    @objc func update(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? true
        let today = enabled ? max(0, call.getInt("today") ?? 0) : 0
        // [{ "date": "2026-12-12", "count": 3 }, ...] voor de komende dagen
        let upcoming = (call.getArray("upcoming") ?? []).compactMap { $0 as? [String: Any] }
        let center = UNUserNotificationCenter.current()

        center.requestAuthorization(options: [.badge]) { granted, _ in
            DispatchQueue.main.async {
                if #available(iOS 16.0, *) {
                    center.setBadgeCount(today, withCompletionHandler: nil)
                } else {
                    UIApplication.shared.applicationIconBadgeNumber = today
                }
            }
            center.getPendingNotificationRequests { pending in
                let old = pending.map { $0.identifier }.filter { $0.hasPrefix(self.prefix) }
                center.removePendingNotificationRequests(withIdentifiers: old)
                if granted && enabled {
                    let cal = Calendar.current
                    for item in upcoming {
                        guard let date = item["date"] as? String,
                              let count = (item["count"] as? NSNumber)?.intValue else { continue }
                        let parts = date.split(separator: "-").compactMap { Int($0) }
                        guard parts.count == 3 else { continue }
                        var comps = DateComponents()
                        comps.calendar = cal
                        comps.year = parts[0]; comps.month = parts[1]; comps.day = parts[2]
                        comps.hour = 0; comps.minute = 0; comps.second = 5
                        let content = UNMutableNotificationContent()
                        content.badge = NSNumber(value: max(0, count)) // alleen het getal, geen tekst of geluid
                        let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
                        center.add(UNNotificationRequest(identifier: self.prefix + date, content: content, trigger: trigger))
                    }
                }
                call.resolve(["granted": granted])
            }
        }
    }
}
