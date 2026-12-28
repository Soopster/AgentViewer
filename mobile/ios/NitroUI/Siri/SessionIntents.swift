import AppIntents
import AppPlatform
import SwiftUI

// What Siri can do. Approving an agent's request is left out on purpose: a person should read a command
// before allowing it, so "open" shows it instead.

struct CheckSessions: AppIntent {
  static let title: LocalizedStringResource = "Check Agents"
  static let description = IntentDescription("Says which coding agents are working on the paired computer and which are waiting for an answer.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication

  func perform() async throws -> some IntentResult & ReturnsValue<[SessionEntity]> & ProvidesDialog & ShowsSnippetView {
    let machine = try PairedComputer.active()
    let busy = try await SessionQuery.all(on: machine).filter { $0.status != SessionEntity.idle }
    let waiting = busy.filter { $0.status == SessionEntity.waiting }, working = busy.filter { $0.status == SessionEntity.working }
    func names(_ sessions: [SessionEntity]) -> String {
      let shown = sessions.prefix(3).map(\.title).joined(separator: "; ")
      return sessions.count > 3 ? "\(shown); and \(sessions.count - 3) more" : shown
    }
    var parts: [String] = []
    if !waiting.isEmpty { parts.append("\(waiting.count) \(waiting.count == 1 ? "needs" : "need") you: \(names(waiting)).") }
    if !working.isEmpty { parts.append("\(working.count) working: \(names(working)).") }
    if parts.isEmpty { parts.append("Nothing is running on \(machine.name).") }
    return .result(value: waiting + working, dialog: "\(parts.joined(separator: " "))", view: SessionRows(sessions: waiting + working))
  }
}

struct ReadLatestReply: AppIntent {
  static let title: LocalizedStringResource = "Read Latest Reply"
  static let description = IntentDescription("Gets the last thing an agent wrote in a session.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Read the latest reply in \(\.$session)") }

  @Parameter(title: "Session", description: "The session to read")
  var session: SessionEntity

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
    let (machine, held) = try await session.resolve()
    guard let reply = try await machine.latestReply(held) else { throw SiriProblem("The agent has not written anything there yet.") }
    // The whole reply is the value; speech gets its start.
    let spoken = reply.count > 600 ? "\(reply.prefix(600))…" : reply
    return .result(value: reply, dialog: IntentDialog(full: "\(spoken)", supporting: "The latest from \(session.agent):"), view: ReplyView(session: session, reply: reply))
  }
}

struct SendToSession: AppIntent {
  static let title: LocalizedStringResource = "Send Message to Agent"
  static let description = IntentDescription("Sends a message to the agent in an existing session. A working agent gets it straight away; an idle one starts work on it.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Send \(\.$message) to \(\.$session)") }

  @Parameter(title: "Message", description: "What to tell the agent, in the person's own words", inputOptions: .init(multiline: true), requestValueDialog: "What should I tell the agent?")
  var message: String
  @Parameter(title: "Session", description: "The session that gets the message")
  var session: SessionEntity

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let (machine, held) = try await session.resolve()
    try machine.requireControl()
    // An agent acts on what it is told, and speech is easily misheard.
    let question: IntentDialog = "Send “\(message)” to \(held.title)?"
    try await confirm(question) { try await $message.requestConfirmation(for: message, dialog: question) }
    try await machine.send(message, to: held)
    return .result(dialog: "Sent to \(held.title).")
  }
}

struct StartSession: AppIntent {
  static let title: LocalizedStringResource = "Start Agent Session"
  static let description = IntentDescription("Starts a new session that works on a task, with the same agent and folder as an existing session.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Start a session to \(\.$task)") { \.$like } }

  @Parameter(title: "Task", description: "What the agent should do, in the person's own words", inputOptions: .init(multiline: true), requestValueDialog: "What should the agent do?")
  var task: String
  @Parameter(title: "Same Agent and Folder As", description: "A session whose agent and folder to use. Left out, the most recent session's.")
  var like: SessionEntity?

  func perform() async throws -> some IntentResult & ReturnsValue<SessionEntity> & ProvidesDialog {
    let machine: PairedComputer, model: RemoteSession
    if let like {
      (machine, model) = try await like.resolve()
    } else {
      machine = try PairedComputer.active()
      guard let latest = try await machine.sessions().first(where: { !($0.cwd ?? "").isEmpty }) else {
        throw SiriProblem("There is no session to take a folder from yet. Start the first one in Brumby.")
      }
      model = latest
    }
    try machine.requireControl()
    let question: IntentDialog = "Have \(model.agentName) start on “\(task)” in \(model.folder)?"
    try await confirm(question) { try await $task.requestConfirmation(for: task, dialog: question) }
    var made = try await machine.start(task, like: model)
    made.firstPrompt = task
    return .result(value: SessionEntity(made, on: machine, waiting: false), dialog: "\(model.agentName) has started in \(model.folder).")
  }
}

struct StopSession: AppIntent {
  static let title: LocalizedStringResource = "Stop Agent"
  static let description = IntentDescription("Stops the agent working in a session. The session and what it has done are kept.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Stop the agent in \(\.$session)") }

  @Parameter(title: "Session", description: "The session whose agent to stop")
  var session: SessionEntity

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let (machine, held) = try await session.resolve()
    try machine.requireControl()
    guard try await machine.running()[held.key] != nil else { return .result(dialog: "Nothing is running in \(held.title).") }
    let question: IntentDialog = "Stop the agent in \(held.title)?"
    try await confirm(question) { try await $session.requestConfirmation(for: session, dialog: question) }
    try await machine.stop(held)
    return .result(dialog: "Stopped.")
  }
}

/// Lets a shortcut do something once an agent is done.
@available(iOS 27.0, *)
struct WaitForAgent: LongRunningIntent, CancellableIntent {
  static let title: LocalizedStringResource = "Wait for Agent"
  static let description = IntentDescription("Waits until the agent in a session finishes or needs an answer, then gives the session as it is by then.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Wait up to \(\.$minutes) minutes for the agent in \(\.$session)") }

  @Parameter(title: "Session", description: "The session whose agent to wait for")
  var session: SessionEntity
  @Parameter(title: "Minutes", description: "How long to wait at most", default: 30, inclusiveRange: (1, 240))
  var minutes: Int

  private static let pause = 5

  func perform() async throws -> some IntentResult & ReturnsValue<SessionEntity> & ProvidesDialog {
    let (machine, held) = try await session.resolve()
    let asks = try await performBackgroundTask {
      // The bar is the time allowed: how much work an agent has left is not known.
      progress.totalUnitCount = Int64(minutes * 60)
      progress.localizedDescription = held.title
      progress.localizedAdditionalDescription = "\(held.agentName) is working"
      let start = ContinuousClock.now
      var misses = 0
      while true {
        do {
          let running = try await machine.running()
          misses = 0
          guard let asks = running[held.key] else { return false }
          if asks { return true }
        } catch let problem as SiriProblem {
          // A phone changes networks, and the agent goes on without it.
          misses += 1
          if misses >= 6 { throw problem }
        }
        let passed = Int(start.duration(to: .now).components.seconds)
        guard passed < minutes * 60 else { throw SiriProblem("\(held.agentName) is still working after \(minutes) minutes.") }
        progress.completedUnitCount = Int64(passed)
        try await Task.sleep(for: .seconds(Self.pause))
      }
    } onCancel: { _ in }
    return .result(
      value: SessionEntity(held, on: machine, waiting: asks ? true : nil),
      dialog: asks ? "\(held.title) needs you." : "The agent in \(held.title) has stopped working.")
  }
}

struct SettleSession: AppIntent {
  static let title: LocalizedStringResource = "Settle Session"
  static let description = IntentDescription("Moves a session that is dealt with out of the list. Nothing is deleted, and it can be reopened.")
  static let authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication
  static var parameterSummary: some ParameterSummary { Summary("Settle \(\.$session)") }

  @Parameter(title: "Session", description: "The session to settle")
  var session: SessionEntity

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let (machine, held) = try await session.resolve()
    try machine.requireControl()
    try await machine.file(held, "settle")
    if #available(iOS 26.0, *) {
      await MainActor.run {
        undoManager?.registerUndo(withTarget: PhoneNotifications.shared) { _ in Task { try? await machine.file(held, "reopen") } }
        undoManager?.setActionName("Settle Session")
      }
    }
    return .result(dialog: "Settled \(held.title).")
  }
}
@available(iOS 26.0, *) extension SettleSession: UndoableIntent {}

struct OpenSession: OpenIntent {
  static let title: LocalizedStringResource = "Open Session"
  static let description = IntentDescription("Opens a session in Brumby, where a waiting request can be read and answered.")

  @Parameter(title: "Session", description: "The session to open")
  var target: SessionEntity

  @MainActor
  func perform() async throws -> some IntentResult {
    PhoneNotifications.shared.open(target.id)
    return .result()
  }
}

// What @AppIntent(.tool) writes: Siri may call these. The macro itself cannot be used in an app that also runs on earlier systems.
@available(iOS 27.3, *) extension CheckSessions: ToolIntent {}
@available(iOS 27.3, *) extension ReadLatestReply: ToolIntent {}
@available(iOS 27.3, *) extension SendToSession: ToolIntent {}
@available(iOS 27.3, *) extension StartSession: ToolIntent {}
@available(iOS 27.3, *) extension StopSession: ToolIntent {}
@available(iOS 27.3, *) extension OpenSession: ToolIntent {}
@available(iOS 27.3, *) extension SettleSession: ToolIntent {}
@available(iOS 27.3, *) extension WaitForAgent: ToolIntent {}
@available(iOS 27.3, *) extension OpenScreen: ToolIntent {}

extension AppIntent {
  /// Asks before acting. iOS 17 and earlier can only ask about one of the action's own values, which `earlier` does.
  fileprivate func confirm(_ question: IntentDialog, earlier: () async throws -> Bool) async throws {
    if #available(iOS 18.0, *) {
      try await requestConfirmation(dialog: question)
    } else if try await !earlier() {
      throw SiriProblem("Nothing was done.")
    }
  }
}

/// For the Action button, Spotlight, and Siri before iOS 27.3. Later Siris use the actions above directly.
struct BrumbyShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: CheckSessions(), phrases: ["Check my agents in \(.applicationName)", "What is \(.applicationName) working on"], shortTitle: "Check Agents", systemImageName: "bell")
    AppShortcut(intent: StartSession(), phrases: ["Start a session in \(.applicationName)", "Give \(.applicationName) a task"], shortTitle: "Start Session", systemImageName: "square.and.pencil")
    AppShortcut(intent: SendToSession(), phrases: ["Send a message in \(.applicationName)", "Message an agent in \(.applicationName)"], shortTitle: "Send Message", systemImageName: "paperplane")
    AppShortcut(intent: ReadLatestReply(), phrases: ["Read the latest reply in \(.applicationName)"], shortTitle: "Latest Reply", systemImageName: "text.bubble")
    AppShortcut(intent: OpenSession(), phrases: ["Open a session in \(.applicationName)"], shortTitle: "Open Session", systemImageName: "bubble.left.and.bubble.right")
    AppShortcut(intent: OpenScreen(), phrases: ["Open \(\.$target) in \(.applicationName)"], shortTitle: "Open Screen", systemImageName: "square.grid.2x2")
  }
}
