import AppIntents
import SwiftUI
import WidgetKit

@main
struct BrumbyWidgets: WidgetBundle {
  var body: some Widget {
    AgentsWidget()
    if #available(iOS 18.0, *) { NewSessionControl() }
  }
}

struct AgentsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "agents", provider: AgentsProvider()) { AgentsView(entry: $0) }
      .configurationDisplayName("Agents")
      .description("See which agents need you and which are at work.")
      .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

/// For Control Center, the Lock Screen and the Action button.
@available(iOS 18.0, *)
struct NewSessionControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "new-session") {
      ControlWidgetButton(action: OpenURLIntent(AgentRow.link("go:new")!)) { Label("New Session", systemImage: "square.and.pencil") }
    }
    .displayName("New Session")
    .description("Starts a session in Brumby.")
  }
}

/// Asks the computer again. The system updates a widget after its own button was pressed.
struct RefreshAgents: AppIntent {
  static let title: LocalizedStringResource = "Refresh Agents"
  static let isDiscoverable = false
  func perform() async throws -> some IntentResult { .result() }
}

extension AgentRow.State {
  // A shape of its own for each state: a tinted widget has one colour.
  var symbol: String { self == .waiting ? "exclamationmark.bubble.fill" : self == .working ? "ellipsis.circle.fill" : "checkmark.circle" }
  var tint: Color { self == .waiting ? .orange : self == .working ? .blue : .secondary }
  var said: String { self == .waiting ? "Needs you" : self == .working ? "Working" : "Idle" }
}

extension Agents {
  var state: AgentRow.State { waiting > 0 ? .waiting : working > 0 ? .working : .idle }
  var headline: String {
    waiting > 0 ? "\(waiting) need\(waiting == 1 ? "s" : "") you" : working > 0 ? "\(working) working" : "All quiet"
  }
}

struct AgentsView: View {
  @Environment(\.widgetFamily) private var family
  let entry: AgentsEntry

  var body: some View {
    content
      .containerBackground(for: .widget) { Color(.systemBackground) }
      .widgetURL(entry.agents?.rows.first.flatMap { family == .systemSmall && $0.state != .idle ? $0.url : nil } ?? AgentRow.link("go:activity"))
  }

  @ViewBuilder private var content: some View {
    if let agents = entry.agents {
      switch family {
      case .accessoryInline: Label(agents.headline, systemImage: agents.state.symbol)
      case .accessoryCircular: Circular(agents: agents)
      case .accessoryRectangular: Rectangular(agents: agents, problem: entry.problem)
      case .systemSmall: Small(agents: agents, problem: entry.problem)
      default: Rows(agents: agents, problem: entry.problem, most: family == .systemLarge ? 7 : 3)
      }
    } else if family == .accessoryInline || family == .accessoryCircular {
      Label(entry.isUnpaired ? "Pair a computer" : "No answer", systemImage: "desktopcomputer.trianglebadge.exclamationmark")
        .labelStyle(.automatic)
    } else {
      VStack(alignment: .leading, spacing: 6) {
        Image(systemName: "desktopcomputer").font(.title2).foregroundStyle(.secondary).accessibilityHidden(true)
        Text(entry.isUnpaired ? "Pair a computer in Brumby to see its agents." : "Your computer has not answered yet.").font(.footnote)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
  }
}

private struct Small: View {
  let agents: Agents
  let problem: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(alignment: .top) {
        Image(systemName: agents.state.symbol).font(.title2).foregroundStyle(agents.state.tint).widgetAccentable().accessibilityHidden(true)
        Spacer()
        Refresh()
      }
      Spacer(minLength: 4)
      Text(agents.headline).font(.title3.bold()).minimumScaleFactor(0.8).lineLimit(1)
      if let first = agents.rows.first { Text(first.title).font(.footnote).foregroundStyle(.secondary).lineLimit(2).privacySensitive() }
      AsOf(agents: agents, problem: problem).padding(.top, 6)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }
}

private struct Rows: View {
  let agents: Agents
  let problem: String?
  let most: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 8) {
        Text(agents.headline).font(.headline)
        AsOf(agents: agents, problem: problem)
        Spacer(minLength: 4)
        Refresh()
      }
      .padding(.bottom, 6)
      ForEach(agents.rows.prefix(most)) { row in
        Link(destination: row.url ?? URL(string: "brumby://open")!) {
          HStack(spacing: 10) {
            Image(systemName: row.state.symbol).foregroundStyle(row.state.tint).widgetAccentable().frame(width: 20).accessibilityLabel(row.state.said)
            Text(row.title).font(.subheadline.weight(row.state == .waiting ? .semibold : .regular)).lineLimit(1).privacySensitive()
            Spacer(minLength: 4)
            Text(row.state == .idle ? row.place : row.state.said).font(.caption).foregroundStyle(.secondary).lineLimit(1).layoutPriority(1)
          }
          .frame(maxHeight: .infinity)
        }
      }
      if agents.rows.count < most { Spacer(minLength: 0) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

private struct Rectangular: View {
  let agents: Agents
  let problem: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Label(agents.headline, systemImage: agents.state.symbol).font(.headline).widgetAccentable()
      if let first = agents.rows.first { Text(first.title).font(.caption).lineLimit(1).privacySensitive() }
      AsOf(agents: agents, problem: problem)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct Circular: View {
  let agents: Agents

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      VStack(spacing: 0) {
        Image(systemName: agents.state.symbol).font(.system(size: 17, weight: .semibold)).widgetAccentable()
        if agents.state != .idle { Text("\(agents.waiting > 0 ? agents.waiting : agents.working)").font(.system(size: 17, weight: .bold, design: .rounded)) }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(agents.headline)
  }
}

/// A widget is always a little behind, so it says when it was right.
private struct AsOf: View {
  let agents: Agents
  let problem: String?

  var body: some View {
    HStack(spacing: 3) {
      if let problem { Text(problem); Text("·") }
      Text(agents.asOf, style: .time)
    }
    .font(.caption2).foregroundStyle(.secondary).lineLimit(1)
  }
}

private struct Refresh: View {
  var body: some View {
    Button(intent: RefreshAgents()) { Image(systemName: "arrow.clockwise").font(.footnote.weight(.semibold)).foregroundStyle(.secondary).frame(width: 28, height: 28).contentShape(Rectangle()) }
      .buttonStyle(.plain).accessibilityLabel("Refresh")
  }
}
