public import Foundation
public import UserNotifications

/// Receives alerts for the app. Installed at launch, because the tap that launches the app is
/// delivered before any JavaScript runs.
public final class PhoneNotifications: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
  public static let shared = PhoneNotifications()

  private let lock = NSLock()
  private var listener: ((String) -> Void)?
  private var waiting: String?
  private var quiet = ""

  public func install() {
    addWillPresent()
    // The system asks which methods there are as this is set.
    UNUserNotificationCenter.current().delegate = self
  }

  func setQuiet(_ id: String) {
    lock.withLock { quiet = id }
  }

  func setListener(_ next: @escaping (String) -> Void) {
    let id = lock.withLock { () -> String? in
      listener = next
      defer { waiting = nil }
      return waiting
    }
    if let id { next(id) }
  }

  /// Shows an alert that arrives while the app is open, which are nearly all of them. Swift's C++ mode, which Nitro needs,
  /// reads this method's option set as another type, so a plain Swift method is never called (the only sign is a "nearly
  /// matches" warning) and the system then shows nothing.
  private func addWillPresent() {
    typealias Answer = @convention(block) (UInt) -> Void
    let body: @convention(block) (PhoneNotifications, UNUserNotificationCenter, UNNotification, Answer) -> Void = { this, _, alert, answer in
      let hidden = this.lock.withLock { this.quiet == alert.request.identifier }
      let shown: UNNotificationPresentationOptions = hidden ? [] : [.banner, .list, .sound]
      answer(UInt(shown.rawValue))
    }
    class_addMethod(
      PhoneNotifications.self, NSSelectorFromString("userNotificationCenter:willPresentNotification:withCompletionHandler:"),
      imp_implementationWithBlock(body), "v@:@@@?")
  }

  public func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    open(response.notification.request.identifier)
    completionHandler()
  }

  /// Opens the session an alert's id names, once JavaScript is there to do it. Siri opens sessions this way too.
  public func open(_ id: String) {
    let deliver = lock.withLock { () -> ((String) -> Void)? in
      if listener == nil { waiting = id }
      return listener
    }
    deliver?(id)
  }
}
