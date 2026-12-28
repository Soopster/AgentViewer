internal import CoreText
internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridCodeView: HybridCodeViewSpec {
  typealias AllowedChildrenType = Never

  let view: CodeHostView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    let host = CodeHostView()
    view = host
    layoutNode = LayoutNode(measure: { width, widthMode, _, _ in
      let available = widthMode == NLMeasureUndefined ? CGFloat.greatestFiniteMagnitude : CGFloat(width)
      let size = host.size(fitting: available)
      return NLSize(width: widthMode == NLMeasureExactly ? width : Float(min(available, size.width)), height: Float(size.height))
    })
    try super.init()
  }

  var inset: Double = 0 {
    didSet { if inset != oldValue { view.inset = inset; layoutNode.markDirty() } }
  }

  func show(text: String, runs: [Double], kinds: [Double], numbers: [Double], fontSize: Double, wraps: Bool) throws {
    // New colours for the same text change no size.
    if view.show(text: text, runs: runs, kinds: kinds.map { Int($0) }, numbers: numbers.map { Int($0) }, fontSize: fontSize, wraps: wraps) { layoutNode.markDirty() }
  }

  func setColors(text: Double, quiet: Double, added: Double, removed: Double, hunk: Double) throws {
    view.setColors(CodeColors(text: UIColor(packed: text), quiet: UIColor(packed: quiet), added: UIColor(packed: added), removed: UIColor(packed: removed), hunk: UIColor(packed: hunk)))
  }
}

struct CodeColors: Equatable {
  var text = UIColor.label, quiet = UIColor.secondaryLabel, added = UIColor.systemGreen, removed = UIColor.systemRed, hunk = UIColor.clear
}

/// Draws only the width of its frame and moves the text inside it, so a very long line costs no memory. Kinds are those
/// of `LINE` in mobile/src/api/diff.ts.
final class CodeHostView: UIView, UIScrollViewDelegate {
  /// The one a finger went down on last. A pan on it is not a swipe between screens.
  private weak static var touched: CodeHostView?
  static var isTouchingWide: Bool { touched.map { $0.isWide && $0.scroll.panGestureRecognizer.numberOfTouches > 0 } ?? false }

  var inset: CGFloat = 0 { didSet { broken = nil; setNeedsLayout(); setNeedsDisplay() } }

  private struct Piece { let line: CTLine; let source: Int; let first: Bool }
  private let scroll = UIScrollView()
  private var source = NSAttributedString()
  private var text = ""
  private var runs: [Double] = []
  private var kinds: [Int] = []
  private var numbers: [Int] = []
  private var ranges: [NSRange] = []
  private var fontSize: CGFloat = 0
  private var wraps = false
  private var colors = CodeColors()
  private var broken: (width: CGFloat, pieces: [Piece], widest: CGFloat)?

  private var font = UIFont.monospacedSystemFont(ofSize: 13, weight: .regular)
  private var letter: CGFloat = 8
  private var lineHeight: CGFloat { ceil(fontSize * 1.42) }
  private var isDiff: Bool { !kinds.isEmpty }
  private var digits: Int { numbers.max().map { $0 > 0 ? String($0).count : 0 } ?? 0 }
  /// Numbers and the sign stay in place while the code scrolls.
  private var gutter: CGFloat { isDiff ? (digits > 0 ? CGFloat(digits) * letter * 0.85 + 8 : 0) + letter + 7 : 0 }
  private var isWide: Bool { scroll.contentSize.width > bounds.width + 1 }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    isOpaque = false
    contentMode = .redraw
    clipsToBounds = true
    isAccessibilityElement = true
    accessibilityTraits = .staticText
    scroll.showsVerticalScrollIndicator = false
    scroll.showsHorizontalScrollIndicator = false
    scroll.contentInsetAdjustmentBehavior = .never
    scroll.isDirectionalLockEnabled = true
    scroll.scrollsToTop = false
    scroll.delegate = self
    addSubview(scroll)
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  /// Whether its size may have changed.
  func show(text: String, runs: [Double], kinds: [Int], numbers: [Int], fontSize: CGFloat, wraps: Bool) -> Bool {
    let sameSize = text == self.text && kinds == self.kinds && numbers == self.numbers && fontSize == self.fontSize && wraps == self.wraps
    if sameSize && runs == self.runs { return false }
    self.text = text; self.runs = runs; self.kinds = kinds; self.numbers = numbers; self.fontSize = fontSize; self.wraps = wraps
    font = .monospacedSystemFont(ofSize: fontSize, weight: .regular)
    letter = ("0" as NSString).size(withAttributes: [.font: font]).width
    rebuild()
    if !sameSize {
      let lines = text.components(separatedBy: "\n")
      accessibilityLabel = isDiff ? lines.enumerated().map { at, line in
        let kind = at < kinds.count ? kinds[at] : 0
        return (kind == 1 ? "Added: " : kind == 2 ? "Removed: " : "") + line
      }.joined(separator: "\n") : text
    }
    return !sameSize
  }

  func setColors(_ next: CodeColors) {
    guard next != colors else { return }
    colors = next
    rebuild()
  }

  private func rebuild() {
    let made = NSMutableAttributedString(string: text, attributes: [.font: font, .foregroundColor: colors.text])
    for at in stride(from: 0, to: runs.count - 2, by: 3) {
      guard let start = Int(exactly: runs[at]), let end = Int(exactly: runs[at + 1]), start >= 0, end > start, end <= made.length else { continue }
      made.addAttribute(.foregroundColor, value: UIColor(packed: runs[at + 2]), range: NSRange(location: start, length: end - start))
    }
    source = made
    ranges = []
    var from = 0
    for (at, line) in text.components(separatedBy: "\n").enumerated() {
      let length = (line as NSString).length
      let range = NSRange(location: from, length: length)
      ranges.append(range)
      if at < kinds.count, kinds[at] == 3, length > 0 { made.addAttribute(.foregroundColor, value: colors.quiet, range: range) }
      from += length + 1
    }
    broken = nil
    setNeedsLayout()
    setNeedsDisplay()
  }

  private func pieces(for width: CGFloat) -> (pieces: [Piece], widest: CGFloat) {
    let room = wraps ? max(letter * 8, width - gutter - inset * 2) : .greatestFiniteMagnitude
    if let broken, broken.width == room { return (broken.pieces, broken.widest) }
    var pieces: [Piece] = [], widest: CGFloat = 0
    for (at, range) in ranges.enumerated() {
      let part = source.attributedSubstring(from: range)
      guard wraps, CGFloat(range.length) * letter > room else {
        let line = CTLineCreateWithAttributedString(part)
        widest = max(widest, CTLineGetTypographicBounds(line, nil, nil, nil))
        pieces.append(Piece(line: line, source: at, first: true))
        continue
      }
      let setter = CTTypesetterCreateWithAttributedString(part)
      var start = 0
      while start < range.length {
        let count = max(1, CTTypesetterSuggestLineBreak(setter, start, room))
        pieces.append(Piece(line: CTTypesetterCreateLine(setter, CFRange(location: start, length: count)), source: at, first: start == 0))
        start += count
      }
      widest = room
    }
    broken = (room, pieces, widest)
    return (pieces, widest)
  }

  func size(fitting width: CGFloat) -> CGSize {
    let (pieces, widest) = pieces(for: width)
    return CGSize(width: ceil(widest) + gutter + inset * 2, height: CGFloat(pieces.count) * lineHeight)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    scroll.frame = bounds
    let content = CGSize(width: size(fitting: bounds.width).width, height: bounds.height)
    if scroll.contentSize != content { scroll.contentSize = content }
    scroll.isScrollEnabled = isWide
    if !isWide { scroll.contentOffset = .zero }
  }

  func scrollViewDidScroll(_ scrollView: UIScrollView) { setNeedsDisplay() }

  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = super.hitTest(point, with: event)
    if hit != nil { CodeHostView.touched = self }
    // Code that fits has nothing to scroll: a tap on it belongs to what is behind.
    return isWide ? hit : hit == nil ? nil : self
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    let offset = scroll.contentOffset.x
    let quietFont = UIFont.monospacedDigitSystemFont(ofSize: fontSize * 0.85, weight: .regular)
    let (pieces, _) = pieces(for: bounds.width)
    let base = (lineHeight + font.ascender + font.descender) / 2
    for (at, piece) in pieces.enumerated() {
      let top = CGFloat(at) * lineHeight
      guard top < rect.maxY, top + lineHeight > rect.minY else { continue }
      let kind = piece.source < kinds.count ? kinds[piece.source] : 0
      if isDiff {
        let ground = kind == 1 ? colors.added.withAlphaComponent(0.14) : kind == 2 ? colors.removed.withAlphaComponent(0.14) : kind == 3 ? colors.hunk : nil
        if let ground { ground.setFill(); context.fill(CGRect(x: 0, y: top, width: bounds.width, height: lineHeight)) }
        if piece.first, kind != 3 {
          if piece.source < numbers.count, numbers[piece.source] > 0 {
            let number = NSAttributedString(string: String(numbers[piece.source]), attributes: [.font: quietFont, .foregroundColor: colors.quiet])
            let width = number.size().width
            number.draw(at: CGPoint(x: inset + gutter - letter - 11 - width, y: top + base - quietFont.ascender))
          }
          if kind == 1 || kind == 2 {
            // A sign as well as a colour, for people who do not see the difference between the two.
            NSAttributedString(string: kind == 1 ? "+" : "−", attributes: [.font: font, .foregroundColor: kind == 1 ? colors.added : colors.removed])
              .draw(at: CGPoint(x: inset + gutter - letter - 5, y: top + base - font.ascender))
          }
        }
      }
      context.saveGState()
      let left = isDiff ? inset + gutter : 0
      context.clip(to: CGRect(x: left, y: top, width: bounds.width - left, height: lineHeight))
      context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
      context.textPosition = CGPoint(x: inset + gutter - offset, y: top + base)
      CTLineDraw(piece.line, context)
      context.restoreGState()
    }
  }
}
