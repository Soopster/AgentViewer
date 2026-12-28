internal import ObjectiveC
internal import UIKit

/// What VoiceOver says about a view, and how it answers a finger. Nitro UI has no props for either.
enum ControlTraits {
  static func apply(
    to view: UIView, label: String, value: String, role: ControlRole, selected: Bool, disabled: Bool
  ) {
    view.isAccessibilityElement = true
    if #available(iOS 17.0, *) {
      // Asked for when VoiceOver reads the view, so text that changed since is current.
      view.accessibilityLabelBlock = { [weak view] in label.isEmpty ? view.map(text(in:)) ?? "" : label }
    } else {
      view.accessibilityLabel = label.isEmpty ? text(in: view) : label
    }
    view.accessibilityValue = value.isEmpty ? nil : value
    var traits: UIAccessibilityTraits = []
    switch role {
    case .button: traits = .button
    case .toggle:
      if #available(iOS 17.0, *) { traits = .toggleButton } else { traits = .button }
    case .link: traits = .link
    case .header: traits = .header
    case .text: traits = .staticText
    }
    if selected { traits.insert(.selected) }
    if disabled { traits.insert(.notEnabled) }
    view.accessibilityTraits = traits

    let feedback = view.gestureRecognizers?.lazy.compactMap { $0 as? PressFeedback }.first
    let pressable = role == .button || role == .toggle || role == .link
    if pressable, feedback == nil { view.addGestureRecognizer(PressFeedback()) }
    (feedback ?? view.gestureRecognizers?.lazy.compactMap { $0 as? PressFeedback }.first)?.isEnabled = pressable && !disabled
  }

  /// The text a view shows, in reading order.
  private static func text(in view: UIView) -> String {
    var parts: [String] = []
    func collect(_ view: UIView) {
      for child in view.subviews where !child.isHidden && child.alpha > 0 {
        if let label = child as? UILabel {
          if let text = label.accessibilityLabel, !text.isEmpty { parts.append(text) }
        } else {
          collect(child)
        }
      }
    }
    collect(view)
    return parts.joined(separator: ", ")
  }
}

/// Dims a control while a finger rests on it. It only watches: it never recognizes, so taps and scrolling are unchanged.
private final class PressFeedback: UIGestureRecognizer, UIGestureRecognizerDelegate {
  private var start = CGPoint.zero
  private var resting: CGFloat?
  private var pending: DispatchWorkItem?

  init() {
    super.init(target: nil, action: nil)
    cancelsTouchesInView = false
    delaysTouchesEnded = false
    delegate = self
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let touch = touches.first else { return }
    start = touch.location(in: nil)
    // A flick has moved on by then, so a scrolled list does not flicker.
    let work = DispatchWorkItem { [weak self] in self?.dim() }
    pending = work
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.06, execute: work)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let place = touches.first?.location(in: nil), hypot(place.x - start.x, place.y - start.y) > 10 else { return }
    lift()
    state = .failed
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    if resting == nil { dim() }
    lift()
    state = .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    lift()
    state = .failed
  }

  override func reset() { lift() }

  private func dim() {
    guard let view, resting == nil else { return }
    resting = view.alpha
    view.alpha *= 0.5
  }

  private func lift() {
    pending?.cancel()
    pending = nil
    guard let alpha = resting else { return }
    resting = nil
    UIView.animate(withDuration: 0.2, delay: 0, options: [.allowUserInteraction, .beginFromCurrentState]) { [weak view] in view?.alpha = alpha }
  }

  func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

  /// A button inside a pressable row dims alone.
  func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    var place = touch.view
    while let current = place {
      if current.gestureRecognizers?.contains(where: { $0 is PressFeedback && $0.isEnabled }) == true { return current === view }
      place = current.superview
    }
    return false
  }
}

/// The phone's text size and contrast settings, how it is folded, and when these change.
final class DisplayTraits {
  var onChange: (() -> Void)?
  private var observers: [NSObjectProtocol] = []

  init() {
    observers = [UIContentSizeCategory.didChangeNotification, UIAccessibility.darkerSystemColorsStatusDidChangeNotification].map { name in
      NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.onChange?() }
    }
    observers.append(NotificationCenter.default.addObserver(forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { self?.watchFold() }
    })
  }
  deinit { observers.forEach(NotificationCenter.default.removeObserver) }

  private weak var fold: FoldView?

  @MainActor private func watchFold() {
    // The system can put the app in another window, whose fold the old view would never hear of.
    guard let window = Self.window, fold?.window !== window else { return }
    fold?.removeFromSuperview()
    let view = FoldView(frame: window.bounds)
    view.onChange = { [weak self] in self?.onChange?() }
    window.insertSubview(view, at: 0)
    fold = view
  }

  @MainActor var pose: Pose { watchFold(); return fold?.pose ?? FoldView.flat }

  @MainActor private static var window: UIWindow? {
    UIApplication.shared.connectedScenes.lazy.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
  }

  @MainActor static var widthAfterFold: Double {
    guard #available(iOS 27.1, *) else { return 0 }
    guard let window = Self.window else { return 0 }
    let fold = window.reservedRegions(kind: .division, options: .includeInactive).first { $0.frame.height > $0.frame.width }
    return fold.map { Double(window.bounds.width - $0.frame.midX) } ?? 0
  }

  /// Body text against its size at the standard setting.
  static var textScale: Double { Double(UIFontMetrics(forTextStyle: .body).scaledValue(for: 17) / 17) }
}

/// Lies unseen behind everything. The system lays it out again whenever a region it asked about changes, which is how Apple
/// has an app follow the fold: a hinge's angle is not for layout.
private final class FoldView: UIView {
  var onChange: (() -> Void)?
  static let flat = Pose(keys: 0, fold: 0, narrow: false)
  private(set) var pose = FoldView.flat

  override init(frame: CGRect) {
    super.init(frame: frame)
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    isUserInteractionEnabled = false
    backgroundColor = .clear
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func layoutSubviews() {
    super.layoutSubviews()
    var across: CGRect?
    if #available(iOS 27.1, *) { across = reservedRegions(kind: .division).first { $0.isActive && $0.frame.width > $0.frame.height }?.frame }
    let next = Pose(keys: across.map { Double(bounds.height - $0.maxY) } ?? 0, fold: across.map { Double(bounds.height - $0.minY) } ?? 0, narrow: bounds.width < 720)
    guard next.keys != pose.keys || next.fold != pose.fold || next.narrow != pose.narrow else { return }
    pose = next
    // Told after this layout: the answer changes the layout again.
    DispatchQueue.main.async { [weak self] in self?.onChange?() }
  }
}
