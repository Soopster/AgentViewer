import AppPlatform
import NitroUIRuntime
import UIKit

final class SceneDelegate: NitroUISceneDelegate {
  override func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    super.scene(scene, willConnectTo: session, options: connectionOptions)
    // A link that launched the app arrives here, not in the callback below.
    for context in connectionOptions.urlContexts { open(context.url) }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts { open(context.url) }
  }

  /// A widget's link names a session or a screen, as an alert does. It can only go there.
  private func open(_ url: URL) {
    guard url.scheme?.lowercased() == "brumby", url.host()?.lowercased() == "open" else { AppLinks.shared.open(url); return }
    let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value
    if let id { PhoneNotifications.shared.open(id) }
  }
}
