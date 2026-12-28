import AppIntents
import SwiftUI

/// Sessions as Siri and Shortcuts draw them beside what they say.
struct SessionRows: View {
  let sessions: [SessionEntity]
  private static let most = 4

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      ForEach(sessions.prefix(Self.most)) { SessionRow(session: $0) }
      if sessions.count > Self.most { Text("And \(sessions.count - Self.most) more").font(.footnote).foregroundStyle(.secondary) }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding()
  }
}

struct SessionRow: View {
  let session: SessionEntity

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 10) {
      // A shape of its own for each state, for people who cannot tell the colours apart.
      Image(systemName: session.symbol).foregroundStyle(session.tint).accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 2) {
        Text(session.title).font(.body.weight(.semibold)).lineLimit(2)
        Text([session.status, session.agent, session.folder].filter { !$0.isEmpty }.joined(separator: " · "))
          .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .accessibilityElement(children: .combine)
  }
}

struct ReplyView: View {
  let session: SessionEntity
  let reply: String

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      SessionRow(session: session)
      Text(verbatim: reply).font(.callout).lineLimit(12)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding()
  }
}

extension SessionEntity {
  var symbol: String { status == Self.waiting ? "exclamationmark.bubble.fill" : status == Self.working ? "ellipsis.circle.fill" : "checkmark.circle" }
  var tint: Color { status == Self.waiting ? .orange : status == Self.working ? .blue : .secondary }
}

/// How a session looks wherever Siri shows one. Drawn ahead of time, so only from what the entity holds.
@available(iOS 27.3, *)
extension SessionEntity: SnippetRepresentableEntity {
  static var snippet: some Snippet {
    CardSnippet(supportedFamilies: [.standard, .compact]) { session, _ in SessionRow(session: session) }
  }
}
