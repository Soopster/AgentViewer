import AppIntents
import AppPlatform
import CoreSpotlight

/// Sessions in Spotlight and Siri's suggestions. Off until a person turns it on, because a session's title is what
/// they asked an agent for, and both show it outside the app.
enum Discovery {
  private static let key = "discoverable"
  static var isOn: Bool { UserDefaults.standard.bool(forKey: key) }
  @available(iOS 18.0, *)
  private static var index: CSSearchableIndex { CSSearchableIndex(name: "sessions") }

  static func set(_ on: Bool) {
    UserDefaults.standard.set(on, forKey: key)
    guard #available(iOS 18.0, *) else { return }
    Task { if on { try? await refresh() } else { await forget() } }
  }

  /// Replaces what is indexed, so a session deleted on the computer goes too. A computer that cannot be reached changes nothing.
  @available(iOS 18.0, *)
  static func refresh() async throws {
    let sessions = try await SessionQuery.all(on: .active())
    guard isOn else { return }
    try await index.deleteAppEntities(ofType: SessionEntity.self)
    try await index.indexAppEntities(sessions)
    // Turned off meanwhile.
    if !isOn { await forget() }
  }

  @available(iOS 18.0, *)
  private static func forget() async {
    try? await index.deleteAppEntities(ofType: SessionEntity.self)
    _ = try? await IntentDonationManager.shared.deleteDonations(matching: .intentType(OpenSession.self))
  }

  /// Teaches the system which sessions are opened, and when.
  static func opened(id: String, title: String) {
    guard isOn, #available(iOS 18.0, *) else { return }
    let intent = OpenSession()
    intent.target = SessionEntity(id: id, title: title)
    IntentDonationManager.shared.donate(intent: intent)
  }
}

@available(iOS 18.0, *)
extension SessionEntity: IndexedEntity {
  var attributeSet: CSSearchableItemAttributeSet {
    let attributes = CSSearchableItemAttributeSet(contentType: .text)
    attributes.contentDescription = [agent, folder, computer].filter { !$0.isEmpty }.joined(separator: " · ")
    attributes.contentModificationDate = lastActive
    return attributes
  }
}

@available(iOS 27.0, *)
extension SessionQuery: IndexedEntityQuery {
  func reindexEntities(for identifiers: [String], indexDescription: CSSearchableIndexDescription) async throws { try await reindex() }
  func reindexAllEntities(indexDescription: CSSearchableIndexDescription) async throws { try await reindex() }
  private func reindex() async throws { if Discovery.isOn { try await Discovery.refresh() } }
}

/// Connects the app's own calls to what only this target knows: the entity Siri has for a session.
func connectSiri() {
  OnscreenSession.shared.annotate = { activity, id in
    if #available(iOS 18.2, *) { activity.appEntityIdentifier = EntityIdentifier(for: SessionEntity.self, identifier: id) }
  }
  OnscreenSession.shared.opened = Discovery.opened
  OnscreenSession.shared.setDiscoverable = Discovery.set
}
