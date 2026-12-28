internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import NitroUIRenderer
internal import Speech
internal import UIKit
internal import WidgetKit
internal import UserNotifications

final class HybridPhoneServices: HybridPhoneServicesSpec {
  private let dictation = Dictation()
  private let recording = Recording()
  private let display = DisplayTraits()
  private let speech = Speech()

  private static func permission() async -> PhonePermission {
    switch await UNUserNotificationCenter.current().notificationSettings().authorizationStatus {
    case .notDetermined: return .undetermined
    case .denied: return .denied
    default: return .granted
    }
  }

  func notificationPermission() throws -> any Promise<PhonePermission> {
    return .async { await Self.permission() }
  }

  func requestNotificationPermission() throws -> any Promise<PhonePermission> {
    return .async {
      if await Self.permission() == .undetermined {
        _ = try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
      }
      return await Self.permission()
    }
  }

  func notify(id: String, title: String, body: String, kind: String) throws {
    let content = UNMutableNotificationContent()
    content.title = title
    content.body = body
    content.sound = .default
    content.filterCriteria = kind
    UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
  }

  func setQuietNotification(id: String) throws {
    PhoneNotifications.shared.setQuiet(id)
  }

  func setOnNotificationOpened(listener: any Callback<(String), Void>) throws {
    PhoneNotifications.shared.setListener { listener.callAndForget($0) }
  }

  func describeView(
    view: any HybridViewSpec, label: String, value: String, role: ControlRole, selected: Bool, disabled: Bool
  ) throws {
    ControlTraits.apply(to: view.view, label: label, value: value, role: role, selected: selected, disabled: disabled)
  }

  func describeInput(view: any HybridViewSpec, label: String, fontSize: Double) throws {
    let input: UIView = view.view
    let font = UIFont.systemFont(ofSize: fontSize)
    (input as? UITextView)?.font = font
    (input as? UITextField)?.font = font
    input.accessibilityLabel = label
  }

  func offerText(view: any HybridViewSpec, text: String, canUse: Bool, onUse: any Callback<(String), Void>) throws {
    TextOffer.attach(to: view.view, text: text, speech: speech, onUse: canUse ? { onUse.callAndForget($0) } : nil)
  }

  func cursorToEnd(view: any HybridViewSpec) throws {
    guard let input = view.view as? any UITextInput else { return }
    input.selectedTextRange = input.textRange(from: input.endOfDocument, to: input.endOfDocument)
  }

  func refreshWidgets() throws { WidgetCenter.shared.reloadAllTimelines() }

  func copy(text: String) throws { UIPasteboard.general.string = text }

  func readAloud(text: String) throws { speech.say(text) }

  func isReadingAloud() throws -> Bool { speech.isSpeaking }

  func stopReadingAloud() throws { speech.stop() }

  func announce(text: String) throws {
    UIAccessibility.post(notification: .announcement, argument: text)
  }

  func textScale() throws -> Double { DisplayTraits.textScale }

  func increasedContrast() throws -> Bool { UIAccessibility.isDarkerSystemColorsEnabled }

  func widthAfterFold() throws -> Double { MainActor.assumeIsolated { DisplayTraits.widthAfterFold } }

  func pose() throws -> Pose { MainActor.assumeIsolated { display.pose } }

  func setOnDisplayChanged(listener: any Callback<Void, Void>) throws {
    display.onChange = { listener.callAndForget() }
  }

  func setOnscreenSession(id: String, title: String) throws {
    DispatchQueue.main.async { OnscreenSession.shared.show(id: id, title: title) }
  }

  func setDiscoverable(enabled: Bool) throws {
    OnscreenSession.shared.setDiscoverable?(enabled)
  }

  func touchingWideCode() throws -> Bool { MainActor.assumeIsolated { CodeHostView.isTouchingWide } }

  func setTint(color: Double) throws {
    DispatchQueue.main.async {
      for scene in UIApplication.shared.connectedScenes { (scene as? UIWindowScene)?.windows.forEach { $0.tintColor = UIColor(packed: color) } }
    }
  }

  func setKeepAwake(enabled: Bool) throws {
    DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = enabled }
  }

  func haptic(kind: Haptic) throws {
    DispatchQueue.main.async {
      switch kind {
      case .light: UIImpactFeedbackGenerator(style: .light).impactOccurred()
      case .success: UINotificationFeedbackGenerator().notificationOccurred(.success)
      case .warning: UINotificationFeedbackGenerator().notificationOccurred(.warning)
      }
    }
  }

  func pickImages(limit: Double, longestEdge: Double) throws -> any Promise<[PickedImage]> {
    return .async { @MainActor in try await PhotoPicker.pick(limit: Int(limit), longestEdge: Int(longestEdge)) }
  }

  func microphonePermission() throws -> PhonePermission {
    switch AVAudioSession.sharedInstance().recordPermission {
    case .granted: return .granted
    case .denied: return .denied
    default: return .undetermined
    }
  }

  func requestMicrophonePermission() throws -> any Promise<PhonePermission> {
    return .async {
      let granted = await withCheckedContinuation { done in
        AVAudioSession.sharedInstance().requestRecordPermission { done.resume(returning: $0) }
      }
      return granted ? .granted : .denied
    }
  }

  func startRecording() throws -> any Promise<Void> {
    return .async { @MainActor in
      self.speech.stop()
      try self.recording.start()
    }
  }

  func finishRecording() throws -> any Promise<ArrayBuffer> {
    return .async { @MainActor in try ArrayBuffer.copy(data: self.recording.finish()) }
  }

  func cancelRecording() throws {
    DispatchQueue.main.async { self.recording.cancel() }
  }

  func canTranscribeOnDevice(language: String) throws -> Bool {
    Dictation.recognizer(language)?.supportsOnDeviceRecognition ?? false
  }

  func dictationLanguages() throws -> [String] {
    SFSpeechRecognizer.supportedLocales().map { $0.identifier(.bcp47) }.sorted()
  }

  func startDictation(
    language: String, onText: any Callback<(String), Void>, onEnd: any Callback<(String), Void>
  ) throws {
    DispatchQueue.main.async {
      self.speech.stop()
      self.dictation.start(
        language: language,
        onText: { onText.callAndForget($0) }, onEnd: { onEnd.callAndForget($0) })
    }
  }

  func stopDictation() throws {
    DispatchQueue.main.async { self.dictation.stop() }
  }
}
