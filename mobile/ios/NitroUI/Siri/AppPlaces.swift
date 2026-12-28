import AppIntents
import AppPlatform

/// Parts of the app to go to. JavaScript reads the raw values: see src/state/alerts.ts.
enum AppPlace: String, AppEnum {
  case sessions, activity, pulls, usage, new

  static let typeDisplayRepresentation: TypeDisplayRepresentation = "Screen"
  static let caseDisplayRepresentations: [AppPlace: DisplayRepresentation] = [
    .sessions: DisplayRepresentation(title: "Sessions", image: .init(systemName: "bubble.left.and.bubble.right")),
    .activity: DisplayRepresentation(title: "Activity", image: .init(systemName: "bell")),
    .pulls: DisplayRepresentation(title: "Pull Requests", image: .init(systemName: "arrow.triangle.pull")),
    .usage: DisplayRepresentation(title: "Usage", image: .init(systemName: "chart.bar")),
    .new: DisplayRepresentation(title: "New Session", image: .init(systemName: "square.and.pencil")),
  ]
}

struct OpenScreen: OpenIntent {
  static let title: LocalizedStringResource = "Open Screen"
  static let description = IntentDescription("Opens a part of Brumby, such as Activity, Usage or a new session.")

  @Parameter(title: "Screen") var target: AppPlace

  @MainActor
  func perform() async throws -> some IntentResult {
    PhoneNotifications.shared.open("go:\(target.rawValue)")
    return .result()
  }
}

/// "Search Brumby for login page".
@available(iOS 27.0, *)
@AppIntent(schema: .system.searchInApp)
struct SearchSessions: ShowInAppSearchResultsIntent {
  static let searchScopes: [StringSearchScope] = [.general]
  var criteria: StringSearchCriteria

  @MainActor
  func perform() async throws -> some IntentResult {
    PhoneNotifications.shared.open("search:\(criteria.term)")
    return .result()
  }
}

/// Offered under Settings > Focus. The system holds back an alert whose kind the filter does not name.
struct AlertsInFocus: SetFocusFilterIntent {
  static let title: LocalizedStringResource = "Filter Alerts"
  static let description = IntentDescription("Chooses which of Brumby's alerts get through while this Focus is on.")

  @Parameter(title: "Only When an Agent Needs You", default: true) var onlyNeeds: Bool

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "Alerts", subtitle: onlyNeeds ? "Only when an agent needs you" : "All")
  }

  var appContext: FocusFilterAppContext {
    FocusFilterAppContext(notificationFilterPredicate: onlyNeeds ? NSPredicate(format: "SELF == %@", "needs") : nil)
  }

  func perform() async throws -> some IntentResult { .result() }
}
