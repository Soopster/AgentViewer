import Foundation
import WidgetKit

/// One session as a widget shows it.
struct AgentRow: Codable, Hashable, Identifiable {
  enum State: String, Codable { case waiting, working, idle }
  /// An alert's id: see src/api/alerts.ts. A link with it opens the session.
  let id: String
  let title: String
  let place: String
  let state: State
  let lastActive: Date?

  var url: URL? { Self.link(id) }

  static func link(_ id: String) -> URL? {
    var parts = URLComponents()
    parts.scheme = "brumby"
    parts.host = "open"
    parts.queryItems = [URLQueryItem(name: "id", value: id)]
    return parts.url
  }
}

/// What a computer said, and when. Kept, so that a widget that cannot reach it says what was true and since when.
struct Agents: Codable {
  let computer: String
  let waiting: Int
  let working: Int
  let rows: [AgentRow]
  let asOf: Date

  private static let key = "agents.v1"
  static var kept: Agents? { UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(Agents.self, from: $0) } }

  static func read() async throws -> Agents {
    let machine = try PairedComputer.active()
    async let sessions = machine.sessions()
    async let running = machine.running()
    let (held, busy) = try await (sessions, running)
    let rows = held.map { session in
      AgentRow(
        id: String(decoding: (try? encoder.encode([machine.id, session.key])) ?? Data(), as: UTF8.self),
        title: session.title, place: session.folder,
        state: busy[session.key].map { $0 ? .waiting : .working } ?? .idle,
        lastActive: session.lastModified.map { Date(timeIntervalSince1970: $0 / 1000) })
    }
    .sorted { ($0.state.order, $1.lastActive ?? .distantPast) < ($1.state.order, $0.lastActive ?? .distantPast) }
    let agents = Agents(
      computer: machine.name, waiting: busy.values.count { $0 }, working: busy.values.count { !$0 }, rows: Array(rows.prefix(8)), asOf: .now)
    if let data = try? JSONEncoder().encode(agents) { UserDefaults.standard.set(data, forKey: key) }
    return agents
  }

  /// Spelled as JSON.stringify does, because ids are compared as text.
  private static let encoder: JSONEncoder = {
    let encoder = JSONEncoder()
    encoder.outputFormatting = .withoutEscapingSlashes
    return encoder
  }()

  static let sample = Agents(
    computer: "MacBook Pro", waiting: 1, working: 2,
    rows: [
      AgentRow(id: "1", title: "Fix the login redirect", place: "web", state: .waiting, lastActive: .now),
      AgentRow(id: "2", title: "Speed up the test suite", place: "api", state: .working, lastActive: .now),
      AgentRow(id: "3", title: "Write release notes", place: "docs", state: .working, lastActive: .now),
      AgentRow(id: "4", title: "Upgrade dependencies", place: "web", state: .idle, lastActive: .now),
    ], asOf: .now)
}

private extension AgentRow.State {
  var order: Int { self == .waiting ? 0 : self == .working ? 1 : 2 }
}

struct AgentsEntry: TimelineEntry {
  let date: Date
  let agents: Agents?
  /// Why it is not up to date, when it is not.
  var problem: String?
  var isUnpaired = false
}

struct AgentsProvider: TimelineProvider {
  func placeholder(in context: Context) -> AgentsEntry { AgentsEntry(date: .now, agents: .sample) }

  func getSnapshot(in context: Context, completion: @escaping @Sendable (AgentsEntry) -> Void) {
    if context.isPreview { completion(AgentsEntry(date: .now, agents: .sample)); return }
    Task { completion(await Self.entry()) }
  }

  func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<AgentsEntry>) -> Void) {
    Task {
      let entry = await Self.entry()
      // The system allows a widget some forty to seventy updates a day, so it asks oftener only while something runs.
      let busy = (entry.agents?.working ?? 0) + (entry.agents?.waiting ?? 0) > 0
      completion(Timeline(entries: [entry], policy: .after(.now.addingTimeInterval(busy ? 10 * 60 : 30 * 60))))
    }
  }

  private static func entry() async -> AgentsEntry {
    do {
      return AgentsEntry(date: .now, agents: try await Agents.read())
    } catch is SecureStore.Failure {
      return AgentsEntry(date: .now, agents: Agents.kept, problem: "Locked")
    } catch {
      let isUnpaired = (try? PairedComputer.all().isEmpty) ?? false
      return AgentsEntry(date: .now, agents: isUnpaired ? nil : Agents.kept, problem: "Not reached", isUnpaired: isUnpaired)
    }
  }
}
