internal import AVFoundation
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

// Follows t3code's QrScannerView (MIT, Copyright (c) 2026 T3 Tools Inc.).
final class HybridQrScannerView: HybridQrScannerViewSpec {
  typealias AllowedChildrenType = Never

  let view = QrScannerHostView()
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  var active: Bool = false {
    didSet { view.active = active }
  }

  func setOnScan(listener: (any Callback<(String), Void>)?) throws {
    view.onScan = listener
  }

  func setOnState(listener: (any Callback<(QrScannerState), Void>)?) throws {
    view.onState = listener
    if let state = view.state { listener?.callAndForget(state) }
  }
}

/// Runs the camera only while active and on screen. The session is configured, started and stopped
/// on its own queue, because those calls block.
final class QrScannerHostView: UIView, AVCaptureMetadataOutputObjectsDelegate {
  var active = false { didSet { if active != oldValue { update() } } }
  var onScan: (any Callback<(String), Void>)?
  var onState: (any Callback<(QrScannerState), Void>)?
  private(set) var state: QrScannerState?

  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "com.soopster.brumby.qr-scanner")
  private var configured = false
  private lazy var preview: AVCaptureVideoPreviewLayer = {
    let layer = AVCaptureVideoPreviewLayer(session: session)
    layer.videoGravity = .resizeAspectFill
    return layer
  }()

  override init(frame: CGRect) {
    super.init(frame: frame)
    clipsToBounds = true
    backgroundColor = .black
    layer.addSublayer(preview)
    // Coming back from Settings with the camera switched on.
    NotificationCenter.default.addObserver(
      self, selector: #selector(update), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    preview.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    update()
  }

  private func report(_ next: QrScannerState) {
    guard state != next else { return }
    state = next
    onState?.callAndForget(next)
  }

  @objc private func update() {
    guard active, window != nil else {
      queue.async { [session] in if session.isRunning { session.stopRunning() } }
      return
    }
    guard AVCaptureDevice.default(for: .video) != nil else { return report(.unavailable) }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: start()
    case .notDetermined:
      report(.starting)
      AVCaptureDevice.requestAccess(for: .video) { [weak self] _ in
        DispatchQueue.main.async { self?.update() }
      }
    default: report(.denied)
    }
  }

  private func start() {
    if state != .scanning { report(.starting) }
    queue.async { [weak self] in
      guard let self else { return }
      if !self.configured { self.configured = self.configure() }
      if self.configured, !self.session.isRunning { self.session.startRunning() }
      let running = self.session.isRunning
      DispatchQueue.main.async {
        // It may have been closed while the camera was starting.
        guard self.active, self.window != nil else { return self.update() }
        self.report(running ? .scanning : .unavailable)
      }
    }
  }

  private func configure() -> Bool {
    guard let device = AVCaptureDevice.default(for: .video),
      let input = try? AVCaptureDeviceInput(device: device)
    else { return false }
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    let output = AVCaptureMetadataOutput()
    guard session.canAddInput(input) else { return false }
    session.addInput(input)
    guard session.canAddOutput(output) else {
      session.removeInput(input)
      return false
    }
    session.addOutput(output)
    output.setMetadataObjectsDelegate(self, queue: .main)
    guard output.availableMetadataObjectTypes.contains(.qr) else { return false }
    output.metadataObjectTypes = [.qr]
    return true
  }

  func metadataOutput(
    _ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject],
    from connection: AVCaptureConnection
  ) {
    guard active,
      let text = metadataObjects.lazy.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first
    else { return }
    onScan?.callAndForget(text)
  }
}
