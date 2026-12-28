internal import NaturalLanguage
internal import AVFoundation
internal import ObjectiveC
internal import UIKit

/// Lets a person hold a piece of text to copy it, hear it or use it, or drag it into another app.
final class TextOffer: NSObject, UIContextMenuInteractionDelegate, UIDragInteractionDelegate {
  private static var key: UInt8 = 0
  private let speech: Speech
  private var text = ""
  private var onUse: ((String) -> Void)?

  private init(speech: Speech) { self.speech = speech }

  /// Interactions hold their delegate weakly, so the view keeps it.
  static func attach(to view: UIView, text: String, speech: Speech, onUse: ((String) -> Void)?) {
    let held = objc_getAssociatedObject(view, &key) as? TextOffer
    let offer = held ?? TextOffer(speech: speech)
    offer.text = text
    offer.onUse = onUse
    guard held == nil else { return }
    objc_setAssociatedObject(view, &key, offer, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    view.addInteraction(UIContextMenuInteraction(delegate: offer))
    let drag = UIDragInteraction(delegate: offer)
    // Off by default on iPhone, where Split View on an iPhone Duo has somewhere to drop it.
    drag.isEnabled = true
    view.addInteraction(drag)
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
    let text = text, speech = speech, onUse = onUse
    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { _ in
      var actions = [UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { _ in UIPasteboard.general.string = text }]
      if let onUse { actions.append(UIAction(title: "Quote in Message", image: UIImage(systemName: "text.quote")) { _ in onUse(text) }) }
      actions.append(speech.isSpeaking
        ? UIAction(title: "Stop Reading", image: UIImage(systemName: "stop")) { _ in speech.stop() }
        : UIAction(title: "Read Aloud", image: UIImage(systemName: "speaker.wave.2")) { _ in speech.say(text) })
      return UIMenu(children: actions)
    }
  }

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    [UIDragItem(itemProvider: NSItemProvider(object: text as NSString))]
  }
}

/// Reads text aloud with the phone's own voices. Used on the main thread.
final class Speech: NSObject, AVSpeechSynthesizerDelegate {
  private lazy var synthesizer: AVSpeechSynthesizer = {
    let made = AVSpeechSynthesizer()
    made.delegate = self
    return made
  }()
  private(set) var isSpeaking = false

  func say(_ text: String) {
    stop()
    let utterance = AVSpeechUtterance(string: text)
    if let language = NLLanguageRecognizer.dominantLanguage(for: text)?.rawValue, !AVSpeechSynthesisVoice.currentLanguageCode().hasPrefix(language) {
      utterance.voice = AVSpeechSynthesisVoice(language: language)
    }
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
    try? AVAudioSession.sharedInstance().setActive(true)
    isSpeaking = true
    synthesizer.speak(utterance)
  }

  func stop() {
    guard isSpeaking else { return }
    synthesizer.stopSpeaking(at: .immediate)
    finish()
  }

  private func finish() {
    isSpeaking = false
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  // One stopped for the next reports late, while the next is already being read.
  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    DispatchQueue.main.async { if self.isSpeaking, !synthesizer.isSpeaking { self.finish() } }
  }
}
