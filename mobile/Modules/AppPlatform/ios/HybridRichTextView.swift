internal import NitroLayout
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

final class HybridRichTextView: HybridRichTextViewSpec {
  typealias AllowedChildrenType = Never

  let view: RichTextHostView
  let layoutNode: LayoutNode
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  override init() throws {
    let host = RichTextHostView()
    view = host
    layoutNode = LayoutNode(measure: { width, widthMode, _, _ in
      let size = host.size(fitting: widthMode == NLMeasureUndefined ? .greatestFiniteMagnitude : CGFloat(width))
      return NLSize(width: widthMode == NLMeasureExactly ? width : Float(size.width), height: Float(size.height))
    })
    try super.init()
  }

  func show(text: String, runs: [Double], fontSize: Double, lineHeight: Double, bold: Bool, color: Double, quiet: Double, accent: Double, codeBackground: Double) throws {
    view.show(RichText(
      text: text, runs: runs.map { Int($0) }, size: fontSize, lineHeight: lineHeight, bold: bold,
      color: UIColor(packed: color), quiet: UIColor(packed: quiet), accent: UIColor(packed: accent), codeBackground: UIColor(packed: codeBackground)))
    layoutNode.markDirty()
  }

  func setOnLink(listener: (any Callback<(Double), Void>)?) throws { view.onLink = listener.map { held in { held.callAndForget($0) } } }

  func setOnUse(listener: (any Callback<(String), Void>)?) throws { view.onUse = listener.map { held in { held.callAndForget($0) } } }
}

extension UIColor {
  /// 0xRRGGBBAA, as colours arrive from JavaScript.
  convenience init(packed: Double) {
    let rgba = UInt32(exactly: packed) ?? 0xff
    self.init(red: CGFloat(rgba >> 24) / 255, green: CGFloat(rgba >> 16 & 255) / 255, blue: CGFloat(rgba >> 8 & 255) / 255, alpha: CGFloat(rgba & 255) / 255)
  }
}

extension NSAttributedString.Key {
  static let codeBackground = NSAttributedString.Key("brumby.code")
  static let quoteBar = NSAttributedString.Key("brumby.quote")
}

/// What a text view shows. The kinds of `runs` are those of `RUN` in mobile/src/api/markdown.ts.
struct RichText {
  let text: String
  let runs: [Int]
  let size, lineHeight: CGFloat
  let bold: Bool
  let color, quiet, accent, codeBackground: UIColor

  func attributed() -> NSAttributedString {
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = lineHeight
    paragraph.maximumLineHeight = lineHeight
    let base = UIFont.systemFont(ofSize: size, weight: bold ? .bold : .regular)
    // A line taller than its font puts all the extra above the letters. Half of it belongs below.
    let lift = max(0, (lineHeight - base.lineHeight) / 2)
    let shown = NSMutableAttributedString(string: text, attributes: [.font: base, .foregroundColor: color, .paragraphStyle: paragraph, .baselineOffset: lift])
    var traits: [(NSRange, UIFontDescriptor.SymbolicTraits)] = []
    var code: [NSRange] = []
    for at in stride(from: 0, to: runs.count - 3, by: 4) {
      let start = runs[at], end = runs[at + 1], value = runs[at + 3]
      guard start >= 0, end > start, end <= shown.length else { continue }
      let range = NSRange(location: start, length: end - start)
      switch runs[at + 2] {
      case 1: traits.append((range, .traitBold))
      case 2: traits.append((range, .traitItalic))
      case 3: code.append(range)
      case 4: shown.addAttribute(.strikethroughStyle, value: NSUnderlineStyle.single.rawValue, range: range)
      case 5: shown.addAttribute(.link, value: "brumby-link:\(value)", range: range)
      case 6: restyle(shown, range) { style in
        // The marker hangs beside the text, which lines up below itself.
        let marker = (self.text as NSString).substring(with: range).prefix { $0 != "\t" }
        let from = style.firstLineHeadIndent + CGFloat(value) * self.size * 1.2
        let width = max(self.size * 1.2, (String(marker) as NSString).size(withAttributes: [.font: base]).width + self.size * 0.45)
        style.firstLineHeadIndent = from
        style.headIndent = from + width
        style.tabStops = [NSTextTab(textAlignment: .left, location: from + width)]
        style.paragraphSpacingBefore = max(style.paragraphSpacingBefore, self.lineHeight * 0.16)
      }
      case 7:
        shown.addAttribute(.foregroundColor, value: quiet, range: range)
        shown.addAttribute(.quoteBar, value: quiet, range: range)
        restyle(shown, range) { style in
          let by = CGFloat(value) * self.size * 0.9
          style.firstLineHeadIndent += by
          style.headIndent += by
          style.tabStops = style.tabStops.map { NSTextTab(textAlignment: .left, location: $0.location + by) }
        }
      case 8: restyle(shown, range) { $0.paragraphSpacingBefore = self.lineHeight * 0.55 }
      default: break
      }
    }
    for (range, trait) in traits {
      shown.enumerateAttribute(.font, in: range) { held, part, _ in
        guard let font = held as? UIFont, let descriptor = font.fontDescriptor.withSymbolicTraits(font.fontDescriptor.symbolicTraits.union(trait)) else { return }
        shown.addAttribute(.font, value: UIFont(descriptor: descriptor, size: font.pointSize), range: part)
      }
    }
    for range in code {
      let heavy = (shown.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont)?.fontDescriptor.symbolicTraits.contains(.traitBold) ?? false
      shown.addAttributes([.font: UIFont.monospacedSystemFont(ofSize: size * 0.88, weight: heavy ? .semibold : .regular), .codeBackground: codeBackground], range: range)
      // Its ground is a little wider than its letters, so what is beside it moves away by as much.
      shown.addAttribute(.kern, value: 3.5, range: NSRange(location: NSMaxRange(range) - 1, length: 1))
      if range.location > 0, (text as NSString).character(at: range.location - 1) == 32 {
        shown.addAttribute(.kern, value: 2, range: NSRange(location: range.location - 1, length: 1))
      }
    }
    return shown
  }

  private func restyle(_ shown: NSMutableAttributedString, _ range: NSRange, _ change: (NSMutableParagraphStyle) -> Void) {
    guard let held = shown.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle,
      let style = held.mutableCopy() as? NSMutableParagraphStyle
    else { return }
    change(style)
    shown.addAttribute(.paragraphStyle, value: style, range: range)
  }
}

/// Draws the rounded ground of inline code and the bar beside a quote.
private final class MarksLayoutManager: NSLayoutManager {
  override func drawBackground(forGlyphRange glyphs: NSRange, at origin: CGPoint) {
    super.drawBackground(forGlyphRange: glyphs, at: origin)
    guard let textStorage, let container = textContainers.first else { return }
    let characters = characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
    textStorage.enumerateAttribute(.codeBackground, in: characters) { value, range, _ in
      guard let color = value as? UIColor, let font = textStorage.attribute(.font, at: range.location, effectiveRange: nil) as? UIFont else { return }
      color.setFill()
      let held = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
      enumerateLineFragments(forGlyphRange: held) { line, _, _, lineGlyphs, _ in
        let part = NSIntersectionRange(held, lineGlyphs)
        guard part.length > 0 else { return }
        let box = self.boundingRect(forGlyphRange: part, in: container)
        let baseline = line.minY + self.location(forGlyphAt: part.location).y
        let ground = CGRect(x: box.minX - 2.5, y: baseline - font.ascender - 1.5, width: box.width + 2, height: font.ascender - font.descender + 3)
        UIBezierPath(roundedRect: ground.offsetBy(dx: origin.x, dy: origin.y), cornerRadius: 5).fill()
      }
    }
    textStorage.enumerateAttribute(.quoteBar, in: characters) { value, range, _ in
      guard let color = value as? UIColor else { return }
      color.withAlphaComponent(0.45).setFill()
      let box = boundingRect(forGlyphRange: glyphRange(forCharacterRange: range, actualCharacterRange: nil), in: container)
      UIBezierPath(roundedRect: CGRect(x: origin.x, y: origin.y + box.minY, width: 3, height: box.height), cornerRadius: 1.5).fill()
    }
  }
}

final class RichTextHostView: UITextView, UITextViewDelegate {
  var onLink: ((Double) -> Void)?
  var onUse: ((String) -> Void)?
  private var measured: (width: CGFloat, size: CGSize)?

  init() {
    let storage = NSTextStorage(), manager = MarksLayoutManager(), container = NSTextContainer(size: .zero)
    container.widthTracksTextView = true
    container.lineFragmentPadding = 0
    storage.addLayoutManager(manager)
    manager.addTextContainer(container)
    super.init(frame: .zero, textContainer: container)
    isEditable = false
    isScrollEnabled = false
    backgroundColor = .clear
    textContainerInset = .zero
    contentInsetAdjustmentBehavior = .never
    // The ground of inline code reaches a little past the text.
    clipsToBounds = false
    delegate = self
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  func show(_ next: RichText) {
    measured = nil
    linkTextAttributes = [.foregroundColor: next.accent, .underlineStyle: NSUnderlineStyle.single.rawValue, .underlineColor: next.accent.withAlphaComponent(0.4)]
    tintColor = next.accent
    attributedText = next.attributed()
  }

  func size(fitting width: CGFloat) -> CGSize {
    if let measured, measured.width == width { return measured.size }
    let fitted = sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
    let size = CGSize(width: min(width, ceil(fitted.width)), height: ceil(fitted.height))
    measured = (width, size)
    return size
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
    guard case .link(let url) = textItem.content, url.scheme == "brumby-link", let at = Double(url.absoluteString.dropFirst("brumby-link:".count)) else { return nil }
    return UIAction { [weak self] _ in self?.onLink?(at) }
  }

  /// Our links hold a place in a list, so the system's menu for them would copy nonsense.
  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem, defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? { nil }

  /// iOS 16. Later systems ask for `primaryActionFor` instead.
  func textView(_ textView: UITextView, shouldInteractWith url: URL, in range: NSRange, interaction: UITextItemInteraction) -> Bool {
    if interaction == .invokeDefaultAction, let at = Double(url.absoluteString.dropFirst("brumby-link:".count)) { onLink?(at) }
    return false
  }

  func textView(_ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
    guard range.length > 0, let onUse else { return nil }
    let text = (self.text as NSString).substring(with: range)
    let quote = UIAction(title: "Quote in Message", image: UIImage(systemName: "text.quote")) { [weak self] _ in
      self?.selectedTextRange = nil
      onUse(text)
    }
    return UIMenu(children: [quote] + suggestedActions)
  }
}
