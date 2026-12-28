internal import AVFoundation
internal import Foundation
internal import NitroModules

/// One recording in a temporary file, which never outlives it. Used on the main thread.
final class Recording {
  private var recorder: AVAudioRecorder?
  /// The computer transcribes at most two minutes.
  private static let longest: TimeInterval = 120

  func start() throws {
    cancel()
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .default, options: .duckOthers)
    try session.setActive(true)
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("dictation-\(UUID().uuidString).m4a")
    let recorder = try AVAudioRecorder(url: url, settings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: 16_000,
      AVNumberOfChannelsKey: 1,
      AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
    ])
    guard recorder.record(forDuration: Self.longest) else { throw RuntimeError("The microphone could not be started.") }
    self.recorder = recorder
  }

  func finish() throws -> Data {
    guard let recorder else { throw RuntimeError("Nothing was recorded.") }
    recorder.stop()
    defer { cancel() }
    return try Data(contentsOf: recorder.url)
  }

  func cancel() {
    guard let recorder else { return }
    self.recorder = nil
    recorder.stop()
    recorder.deleteRecording()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
}
