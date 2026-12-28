public import Foundation
internal import UIKit

/// Tells the system which session is on screen, so a person can say "this session" to Siri.
public final class OnscreenSession: @unchecked Sendable {
  public static let shared = OnscreenSession()
  /// Set by the app, which owns the entity Siri knows a session as.
  public var annotate: ((NSUserActivity, _ id: String) -> Void)?
  /// Told of each session a person opens.
  public var opened: ((_ id: String, _ title: String) -> Void)?
  /// Whether sessions may show in Spotlight and Siri's suggestions.
  public var setDiscoverable: ((Bool) -> Void)?
  private var activity: NSUserActivity?

  /// Called on the main thread. An empty id means no session is on screen.
  func show(id: String, title: String) {
    activity?.invalidate()
    activity = nil
    let root = UIApplication.shared.connectedScenes.lazy
      .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first
    if !id.isEmpty {
      let next = NSUserActivity(activityType: "com.soopster.brumby.session")
      next.title = title
      next.isEligibleForHandoff = false
      next.isEligibleForSearch = false
      annotate?(next, id)
      activity = next
      opened?(id, title)
    }
    root?.userActivity = activity
    activity?.becomeCurrent()
  }
}
