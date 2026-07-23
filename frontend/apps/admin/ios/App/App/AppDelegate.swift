import UIKit
import Capacitor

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

// =============================================================================
// Native bottom navigation — the REAL iOS Liquid Glass.
//
// A Capacitor app is a WKWebView, and web content (CSS backdrop-filter) can only
// approximate Liquid Glass. The genuine system material exists only for native
// UIKit views iOS draws itself. So the bottom nav here is a real UITabBar added
// as an overlay on the bridge's view: on iOS 26 the OS renders it with true
// Liquid Glass automatically, and because that material is translucent the web
// content scrolls under it exactly as the design intends.
//
// The bar is data-driven from JS (`configure`), it reports taps back as the
// `tabSelected` event for the React router to act on, and `setActiveTab` /
// `setBadge` / `show` / `hide` keep it in sync with the web shell.
// =============================================================================

@objc(NativeTabBarPlugin)
public class NativeTabBarPlugin: CAPPlugin, CAPBridgedPlugin, UITabBarDelegate {
    public let identifier = "NativeTabBarPlugin"
    public let jsName = "NativeTabBar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setActiveTab", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise)
    ]

    private var tabBar: UITabBar?
    private var tabIds: [String] = []

    @objc func configure(_ call: CAPPluginCall) {
        let tabs = call.getArray("tabs", JSObject.self) ?? []
        let activeId = call.getString("activeId")
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let container = self.bridge?.viewController?.view else {
                call.reject("No host view")
                return
            }
            self.tabBar?.removeFromSuperview()

            let bar = UITabBar()
            bar.delegate = self
            bar.translatesAutoresizingMaskIntoConstraints = false
            // No custom background: the default UITabBar appearance IS Liquid Glass on iOS 26.

            var items: [UITabBarItem] = []
            var ids: [String] = []
            for (index, tab) in tabs.enumerated() {
                let title = tab["title"] as? String
                let symbol = (tab["icon"] as? String) ?? "circle"
                let identifier = (tab["id"] as? String) ?? "\(index)"
                let item = UITabBarItem(title: title, image: UIImage(systemName: symbol), tag: index)
                if let badge = tab["badge"] as? String, !badge.isEmpty {
                    item.badgeValue = badge
                }
                items.append(item)
                ids.append(identifier)
            }
            bar.items = items
            self.tabIds = ids

            container.addSubview(bar)
            NSLayoutConstraint.activate([
                bar.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                bar.trailingAnchor.constraint(equalTo: container.trailingAnchor),
                bar.bottomAnchor.constraint(equalTo: container.bottomAnchor)
            ])
            if let activeId = activeId, let index = ids.firstIndex(of: activeId) {
                bar.selectedItem = items[index]
            }
            self.tabBar = bar
            call.resolve()
        }
    }

    public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        let index = item.tag
        guard index >= 0 && index < tabIds.count else { return }
        notifyListeners("tabSelected", data: ["id": tabIds[index]])
    }

    @objc func setActiveTab(_ call: CAPPluginCall) {
        guard let identifier = call.getString("id") else { call.reject("id required"); return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let bar = self.tabBar, let items = bar.items,
                  let index = self.tabIds.firstIndex(of: identifier), index < items.count else {
                call.resolve(); return
            }
            bar.selectedItem = items[index]
            call.resolve()
        }
    }

    @objc func setBadge(_ call: CAPPluginCall) {
        guard let identifier = call.getString("id") else { call.reject("id required"); return }
        let value = call.getString("value") ?? ""
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let bar = self.tabBar, let items = bar.items,
                  let index = self.tabIds.firstIndex(of: identifier), index < items.count else {
                call.resolve(); return
            }
            items[index].badgeValue = value.isEmpty ? nil : value
            call.resolve()
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in self?.tabBar?.isHidden = false; call.resolve() }
    }

    @objc func hide(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in self?.tabBar?.isHidden = true; call.resolve() }
    }
}

/// The app's bridge view controller, subclassed only to register the in-app plugin above.
/// `capacitorDidLoad()` is Capacitor's hook for app-local plugins that are not npm packages.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(NativeTabBarPlugin())
    }
}
