// The widgets are built from this file too, with a small Keychain reader of their own.
#if !WIDGET
import AppPlatform
#endif
import Foundation

/// What a person hears when an action cannot be done.
struct SiriProblem: LocalizedError, CustomLocalizedStringResourceConvertible {
  let text: String
  init(_ text: String) { self.text = text }
  var errorDescription: String? { text }
  var localizedStringResource: LocalizedStringResource { "\(text)" }
}

/// The part of lib/types.ts's Session used here.
struct RemoteSession: Decodable, Sendable {
  let sessionId: String
  var provider: String?
  var providerInstanceId: String?
  var providerDisplayName: String?
  var customTitle: String?
  var summary: String?
  var firstPrompt: String?
  var cwd: String?
  var lastModified: Double?
  var parentSessionId: String?
  var isPending: Bool?

  var agent: String { provider ?? "claude" }
  /// The same key as sessionKey in src/api/session.ts.
  var key: String { "\(agent):\(providerInstanceId ?? agent):\(sessionId)" }
  var agentName: String { providerDisplayName ?? agent.capitalized }
  var folder: String { cwd.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "" }
  var title: String {
    let text = [customTitle, summary, firstPrompt].compactMap { $0 }.first { !$0.isEmpty } ?? ""
    let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    return line.isEmpty ? "New session" : String(line.prefix(120))
  }
}

/// A computer paired in the app, reached with this phone's own credential. The request shapes are those of src/api/session.ts.
struct PairedComputer: Decodable, Sendable {
  let id: String
  let name: String
  let origin: String
  let credential: String
  let scope: String

  private struct Saved: Decodable {
    let list: [PairedComputer]
    let active: String?
  }

  static func all() throws -> [PairedComputer] {
    guard let text = try SecureStore.read("machines.v1") else { return [] }
    return try JSONDecoder().decode(Saved.self, from: Data(text.utf8)).list
  }

  /// The computer chosen in the app.
  static func active() throws -> PairedComputer {
    guard let text = try SecureStore.read("machines.v1") else { throw SiriProblem("Pair a computer in Brumby first.") }
    let saved = try JSONDecoder().decode(Saved.self, from: Data(text.utf8))
    guard let computer = saved.list.first(where: { $0.id == saved.active }) ?? saved.list.first else {
      throw SiriProblem("Pair a computer in Brumby first.")
    }
    return computer
  }

  func requireControl() throws {
    if scope != "full" { throw SiriProblem("This phone can only read sessions on \(name).") }
  }

  // MARK: Reading

  func sessions() async throws -> [RemoteSession] {
    struct Answer: Decodable { let sessions: [RemoteSession] }
    let answer: Answer = try await json("/api/sessions?provider=all&limit=200")
    return answer.sessions.filter { ($0.parentSessionId ?? "").isEmpty }
  }

  /// Sessions with a turn running, and whether each waits for an answer.
  func running() async throws -> [String: Bool] {
    struct Ask: Decodable {}
    struct Ref: Decodable {
      let sessionId: String
      let provider: String
      let providerInstanceId: String?
      let pendingPrompts: [Ask]?
      let pendingPermissions: [Ask]?
    }
    struct Answer: Decodable { let running: [Ref] }
    let answer: Answer = try await json("/api/sessions/running")
    return Dictionary(
      answer.running.map { ref in
        let asks = (ref.pendingPrompts?.count ?? 0) + (ref.pendingPermissions?.count ?? 0)
        return ("\(ref.provider):\(ref.providerInstanceId ?? ref.provider):\(ref.sessionId)", asks > 0)
      }, uniquingKeysWith: { $0 || $1 })
  }

  func latestReply(_ session: RemoteSession) async throws -> String? {
    struct Block: Decodable { let type: String; let text: String? }
    enum Content: Decodable {
      case text(String), blocks([Block])
      init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let text = try? value.decode(String.self) { self = .text(text) } else { self = .blocks((try? value.decode([Block].self)) ?? []) }
      }
    }
    struct Body: Decodable { let content: Content? }
    struct Message: Decodable { let type: String; let message: Body? }
    struct Answer: Decodable { let messages: [Message] }
    let answer: Answer = try await json(path(session, "messages", ["tail": "1", "limit": "60"]))
    for message in answer.messages.reversed() where message.type == "assistant" {
      let text: String
      switch message.message?.content {
      case .text(let whole): text = whole
      case .blocks(let blocks): text = blocks.compactMap { $0.type == "text" ? $0.text : nil }.joined(separator: "\n")
      case nil: continue
      }
      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      if !trimmed.isEmpty { return trimmed }
    }
    return nil
  }

  // MARK: Acting

  /// Adds to the turn that is running, or starts one. The turn belongs to the computer and goes on after this returns.
  func send(_ message: String, to session: RemoteSession) async throws {
    if try await running()[session.key] != nil {
      struct Steered: Decodable { struct Result: Decodable { let delivered: Bool?; let deliveryUncertain: Bool? }; let result: Result? }
      let answer: Steered = try await json(path(session, "actions"), body: target(session).merging([
        // Without this an agent that cannot be steered has its turn ended instead.
        "action": "steer", "message": message, "steerRequestId": UUID().uuidString, "allowInterrupt": false,
      ]) { $1 })
      if answer.result?.deliveryUncertain == true { throw SiriProblem("\(name) could not tell whether the agent got that. Check the session before you send it again.") }
      if answer.result?.delivered != true { throw SiriProblem("The agent is busy and cannot take a message until it finishes.") }
      return
    }
    try await startTurn(message, in: session)
  }

  func start(_ message: String, like session: RemoteSession) async throws -> RemoteSession {
    var body = target(session)
    body["cwd"] = session.cwd
    var made: RemoteSession = try await json("/api/sessions/new", body: body)
    made.provider = made.provider ?? session.provider
    made.providerInstanceId = made.providerInstanceId ?? session.providerInstanceId
    made.cwd = made.cwd ?? session.cwd
    if made.isPending != false { made.isPending = true }
    try await startTurn(message, in: made)
    return made
  }

  func stop(_ session: RemoteSession) async throws {
    _ = try await data(request(path(session, "interrupt"), body: target(session)))
  }

  /// Changes where a session is filed: "settle" or "reopen".
  func file(_ session: RemoteSession, _ action: String) async throws {
    _ = try await data(request(path(session, "inbox"), body: target(session).merging(["action": action]) { $1 }))
  }

  private func startTurn(_ message: String, in session: RemoteSession) async throws {
    var body = target(session)
    body["message"] = message
    body["cwd"] = session.cwd
    body["detachOnClientAbort"] = true
    body["turnRequestId"] = "siri-\(UUID().uuidString)"
    if session.isPending == true { body["isPendingSession"] = true }
    // An agent's requests wait for the person, as they do for messages sent from the app.
    if ["claude", "copilot"].contains(session.agent) { body["manualPermissions"] = true }
    if session.agent == "copilot" { body["nativeCommands"] = true }
    let (bytes, response) = try await reached { try await Self.http.bytes(for: request(path(session, "messages"), body: body)) }
    guard let response = response as? HTTPURLResponse, response.statusCode == 200 else {
      var text = Data()
      for try await byte in bytes.prefix(4_000) { text.append(byte) }
      throw problem(text, (response as? HTTPURLResponse)?.statusCode ?? 0)
    }
    // The first event says whether the computer took the message.
    var event = ""
    for try await line in bytes.lines {
      if line.hasPrefix("event:") { event = line.dropFirst(6).trimmingCharacters(in: .whitespaces) }
      guard line.hasPrefix("data:") else { continue }
      if event == "error" { throw problem(Data(line.dropFirst(5).utf8), 500) }
      return
    }
    throw SiriProblem("\(name) closed the connection before it took the message.")
  }

  // MARK: HTTP

  /// Keeps no cookies, and never carries the credential to another address.
  private static let http: URLSession = {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.httpCookieAcceptPolicy = .never
    configuration.timeoutIntervalForRequest = 25
    return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
  }()

  private func target(_ session: RemoteSession) -> [String: Any] {
    var body: [String: Any] = ["provider": session.agent]
    body["providerInstanceId"] = session.providerInstanceId
    return body
  }

  private func path(_ session: RemoteSession, _ route: String, _ query: [String: String] = [:]) -> String {
    var parts = URLComponents()
    parts.queryItems = [URLQueryItem(name: "provider", value: session.agent)]
      + (session.providerInstanceId.map { [URLQueryItem(name: "providerInstanceId", value: $0)] } ?? [])
      + query.map { URLQueryItem(name: $0.key, value: $0.value) }
    let id = session.sessionId.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_."))) ?? ""
    return "/api/sessions/\(id)/\(route)?\(parts.percentEncodedQuery ?? "")"
  }

  private func request(_ path: String, body: [String: Any]? = nil) throws -> URLRequest {
    guard let url = URL(string: origin + path) else { throw SiriProblem("\(name) has an address Brumby cannot read.") }
    var request = URLRequest(url: url)
    if !credential.isEmpty { request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization") }
    if let body {
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try JSONSerialization.data(withJSONObject: body)
    }
    return request
  }

  private func json<T: Decodable>(_ path: String, body: [String: Any]? = nil) async throws -> T {
    try JSONDecoder().decode(T.self, from: await data(request(path, body: body)))
  }

  private func data(_ request: URLRequest) async throws -> Data {
    let (data, response) = try await reached { try await Self.http.data(for: request) }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else { throw problem(data, status) }
    return data
  }

  private func reached<T>(_ work: () async throws -> T) async throws -> T {
    do { return try await work() } catch is URLError { throw SiriProblem("\(name) cannot be reached. Check that it is on and Brumby is running.") }
  }

  private func problem(_ data: Data, _ status: Int) -> SiriProblem {
    if status == 401 { return SiriProblem("\(name) refused this phone. Pair it again in Brumby.") }
    let said = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
    return SiriProblem(said ?? "\(name) answered with an error (\(status)).")
  }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) { completionHandler(nil) }
}
