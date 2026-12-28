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
    for context in connectionOptions.urlContexts { AppLinks.shared.open(context.url) }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    for context in URLContexts { AppLinks.shared.open(context.url) }
  }
}
