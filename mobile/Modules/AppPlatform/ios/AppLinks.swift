public import Foundation
internal import NitroModules

/// Links the scene delegate received, held until JavaScript listens so the one that launched the
/// app is not lost.
public final class AppLinks: @unchecked Sendable {
  public static let shared = AppLinks()

  private let lock = NSLock()
  private var pending: [String] = []
  private var listener: (any Callback<(String), Void>)?

  public func open(_ url: URL) {
    let current: (any Callback<(String), Void>)? = lock.withLock {
      if listener == nil { pending.append(url.absoluteString) }
      return listener
    }
    current?.callAndForget(url.absoluteString)
  }

  func setListener(_ next: any Callback<(String), Void>) {
    let held: [String] = lock.withLock {
      listener = next
      defer { pending = [] }
      return pending
    }
    for url in held { next.callAndForget(url) }
  }
}
