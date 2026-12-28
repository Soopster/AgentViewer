internal import AVFoundation
internal import Speech
internal import UIKit

/// Speech to text from the microphone. Everything here runs on the main thread except the audio tap.
final class Dictation {
  typealias Text = (String) -> Void

  private let engine = AVAudioEngine()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var onEnd: Text?
  private var observers: [any NSObjectProtocol] = []
  /// Tells a callback of a finished run from one of the run going on now.
  private var run = 0
  /// Text of utterances already closed. The recogniser starts again from nothing after a pause.
  private var closed = ""
  private var utterance = ""
  private var utteranceEnded = false

  static func recognizer(_ language: String) -> SFSpeechRecognizer? {
    language.isEmpty ? SFSpeechRecognizer() : SFSpeechRecognizer(locale: Locale(identifier: language))
  }

  func start(language: String, onText: @escaping Text, onEnd: @escaping Text) {
    finish("")
    run += 1
    let run = self.run
    self.onEnd = onEnd
    SFSpeechRecognizer.requestAuthorization { status in
      DispatchQueue.main.async {
        guard run == self.run, self.onEnd != nil else { return }
        guard status == .authorized else {
          return self.finish("Brumby is not allowed to use speech recognition. Turn it on for Brumby in Settings.")
        }
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
          DispatchQueue.main.async {
            guard run == self.run, self.onEnd != nil else { return }
            guard granted else {
              return self.finish("Brumby is not allowed to use the microphone. Turn it on for Brumby in Settings.")
            }
            self.listen(run, language: language, onText: onText)
          }
        }
      }
    }
  }

  private func listen(_ run: Int, language: String, onText: @escaping Text) {
    guard let recognizer = Self.recognizer(language) else { return finish("Dictation does not know this language. Choose another in Settings, Voice.") }
    guard recognizer.isAvailable else { return finish("Dictation is not available right now.") }
    guard recognizer.supportsOnDeviceRecognition else {
      return finish("This phone cannot transcribe this language itself. In Settings, Voice, transcribe on your computer or choose another language.")
    }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = true
    request.addsPunctuation = true
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement, options: .duckOthers)
      try session.setActive(true, options: .notifyOthersOnDeactivation)
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      // Installing a tap with an empty format stops the app.
      guard format.sampleRate > 0, format.channelCount > 0 else { return finish("This device has no microphone.") }
      input.removeTap(onBus: 0)
      input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
      engine.prepare()
      try engine.start()
    } catch {
      return finish("The microphone could not be started. \(error.localizedDescription)")
    }
    self.request = request
    closed = ""
    utterance = ""
    utteranceEnded = false
    task = recognizer.recognitionTask(with: request) { result, error in
      DispatchQueue.main.async {
        guard run == self.run, self.onEnd != nil else { return }
        if let result {
          onText(self.heard(result))
          if result.isFinal { return self.finish("") }
        }
        // Stopping without having said anything is reported as an error too.
        if let error { self.finish(self.engine.isRunning ? error.localizedDescription : "") }
      }
    }
    let center = NotificationCenter.default
    for name in [AVAudioSession.interruptionNotification, UIApplication.didEnterBackgroundNotification] {
      observers.append(center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in self?.stop() })
    }
  }

  private func heard(_ result: SFSpeechRecognitionResult) -> String {
    let next = result.bestTranscription.formattedString
    if utteranceEnded, !next.isEmpty, !next.hasPrefix(String(utterance.prefix(8))) {
      closed += utterance + " "
      utterance = ""
    }
    if !next.isEmpty { utterance = next }
    utteranceEnded = result.speechRecognitionMetadata != nil
    return closed + utterance
  }

  func stop() {
    guard onEnd != nil else { return }
    guard request != nil else { return finish("") }
    stopAudio()
    let run = self.run
    // The last words usually arrive within a second. Never leave the caller waiting for them.
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { if run == self.run { self.finish("") } }
  }

  private func stopAudio() {
    if engine.isRunning {
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
    }
    request?.endAudio()
  }

  private func finish(_ problem: String) {
    guard let onEnd else { return }
    self.onEnd = nil
    let listening = request != nil
    stopAudio()
    task?.cancel()
    task = nil
    request = nil
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    if listening { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    onEnd(problem)
  }
}
