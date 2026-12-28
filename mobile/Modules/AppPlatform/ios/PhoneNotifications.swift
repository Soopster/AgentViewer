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

  public func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    let hidden = lock.withLock { quiet == notification.request.identifier }
    completionHandler(hidden ? [] : [.banner, .list, .sound])
  }

  public func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let id = response.notification.request.identifier
    let deliver = lock.withLock { () -> ((String) -> Void)? in
      if listener == nil { waiting = id }
      return listener
    }
    deliver?(id)
    completionHandler()
  }
}
