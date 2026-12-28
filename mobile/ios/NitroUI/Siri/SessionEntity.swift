import AppIntents
import CoreTransferable
import Foundation
import UniformTypeIdentifiers

/// A session as Siri and Shortcuts know it. In Spotlight only when a person asks for that: see Discovery.
struct SessionEntity: AppEntity {
  static let waiting = "Needs you"
  static let working = "Working"
  static let idle = "Idle"

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Session"
  static let defaultQuery = SessionQuery()
  @available(iOS 27.3, *)
  static var authenticationPolicy: IntentAuthenticationPolicy { .requiresLocalDeviceAuthentication }

  /// An alert's id (src/api/alerts.ts), so opening one works as a tapped alert does.
  let id: String
  @Property(title: "Title") var title: String
  @Property(title: "Agent") var agent: String
  @Property(title: "Folder") var folder: String
  @Property(title: "Computer") var computer: String
  @Property(title: "Status") var status: String
  @Property(title: "Last Active") var lastActive: Date?

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(title)", subtitle: "\([status, agent, folder].filter { !$0.isEmpty }.joined(separator: " · "))")
  }

  init(_ session: RemoteSession, on machine: PairedComputer, waiting: Bool?) {
    id = Self.id(machine: machine.id, key: session.key)
    title = session.title
    agent = session.agentName
    folder = session.folder
    computer = machine.name
    status = switch waiting { case true?: Self.waiting; case false?: Self.working; case nil: Self.idle }
    lastActive = session.lastModified.map { Date(timeIntervalSince1970: $0 / 1000) }
  }

  /// One known only by what the app shows of it.
  init(id: String, title: String) {
    self.id = id
    self.title = title
    agent = ""
    folder = ""
    computer = ""
    status = Self.idle
  }

  /// Spelled as JSON.stringify does, because ids are compared as text.
  static func id(machine: String, key: String) -> String {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    return (try? encoder.encode([machine, key])).map { String(decoding: $0, as: UTF8.self) } ?? ""
  }

  static func parts(_ id: String) -> (machine: String, key: String)? {
    guard let parts = try? JSONDecoder().decode([String].self, from: Data(id.utf8)), parts.count == 2 else { return nil }
    return (parts[0], parts[1])
  }

  /// The session and its computer as they are now.
  func resolve() async throws -> (PairedComputer, RemoteSession) {
    guard let parts = Self.parts(id), let machine = try PairedComputer.all().first(where: { $0.id == parts.machine }) else {
      throw SiriProblem("That computer is no longer paired with this phone.")
    }
    guard let session = try await machine.sessions().first(where: { $0.key == parts.key }) else {
      throw SiriProblem("That session is no longer on \(machine.name).")
    }
    return (machine, session)
  }
}

struct SessionQuery: EntityStringQuery {
  static func all(on machine: PairedComputer) async throws -> [SessionEntity] {
    async let sessions = machine.sessions()
    async let running = machine.running()
    let (held, busy) = try await (sessions, running)
    return held.map { SessionEntity($0, on: machine, waiting: busy[$0.key]) }
  }

  func entities(for identifiers: [String]) async throws -> [SessionEntity] {
    let wanted = Set(identifiers)
    let machines = Set(identifiers.compactMap { SessionEntity.parts($0)?.machine })
    var found: [SessionEntity] = []
    for machine in try PairedComputer.all() where machines.contains(machine.id) {
      found += try await Self.all(on: machine).filter { wanted.contains($0.id) }
    }
    return found
  }

  func entities(matching string: String) async throws -> [SessionEntity] {
    let words = string.lowercased().split(whereSeparator: \.isWhitespace)
    return try await Self.all(on: .active()).filter { session in
      let text = "\(session.title) \(session.agent) \(session.folder)".lowercased()
      return words.allSatisfy { text.contains($0) }
    }
  }

  func suggestedEntities() async throws -> [SessionEntity] {
    try await Array(Self.all(on: .active()).prefix(30))
  }
}

@available(iOS 17.0, *)
extension SessionQuery: EnumerableEntityQuery {
  func allEntities() async throws -> [SessionEntity] { try await Self.all(on: .active()) }
}

/// What another app or a later step gets when it is handed a session: its latest reply, under its title.
extension SessionEntity: Transferable {
  static var transferRepresentation: some TransferRepresentation {
    DataRepresentation(exportedContentType: .utf8PlainText) { session in
      let (machine, held) = try await session.resolve()
      return Data([session.title, try await machine.latestReply(held)].compactMap { $0 }.joined(separator: "\n\n").utf8)
    }
  }
}
