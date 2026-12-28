internal import Foundation
internal import ImageIO
internal import NitroModules
internal import PhotosUI
internal import UIKit
internal import UniformTypeIdentifiers

/// One showing of the system photo picker.
@MainActor
final class PhotoPicker: NSObject, PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
  private static var showing: PhotoPicker?
  private var done: CheckedContinuation<[PHPickerResult], Never>?

  static func pick(limit: Int, longestEdge: Int) async throws -> [PickedImage] {
    guard showing == nil else { return [] }
    let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.keyWindow != nil }
    guard var presenter = scene?.keyWindow?.rootViewController else { throw RuntimeError("There is no window to show photos in.") }
    while let next = presenter.presentedViewController { presenter = next }

    var configuration = PHPickerConfiguration()
    configuration.filter = .images
    configuration.selectionLimit = max(1, limit)
    let controller = PHPickerViewController(configuration: configuration)
    let picker = PhotoPicker()
    controller.delegate = picker
    showing = picker
    defer { showing = nil }
    let results = await withCheckedContinuation { done in
      picker.done = done
      presenter.present(controller, animated: true)
      controller.presentationController?.delegate = picker
    }
    var images: [PickedImage] = []
    for result in results {
      let data = try await load(result.itemProvider)
      let name = result.itemProvider.suggestedName ?? "Photo"
      images.append(try await Task.detached { try encode(data, name: name, longestEdge: longestEdge) }.value)
    }
    return images
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    finish(results)
  }

  // Swiping the sheet away is not reported to the picker's own delegate.
  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish([]) }

  private func finish(_ results: [PHPickerResult]) {
    done?.resume(returning: results)
    done = nil
  }

  private static func load(_ provider: NSItemProvider) async throws -> Data {
    try await withCheckedThrowingContinuation { done in
      _ = provider.loadDataRepresentation(for: .image) { data, error in
        if let data { done.resume(returning: data) } else { done.resume(throwing: error ?? RuntimeError("A photo could not be read.")) }
      }
    }
  }
}

/// Agents read JPEG, PNG, GIF and WebP. Anything else, such as HEIC, becomes a JPEG.
private func encode(_ data: Data, name: String, longestEdge: Int) throws -> PickedImage {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil),
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int
  else { throw RuntimeError("A photo could not be read.") }
  let type = CGImageSourceGetType(source).flatMap { UTType($0 as String) }
  let longest = max(width, height)
  if let type, [UTType.jpeg, .png, .gif, .webP].contains(type), longestEdge == 0 || longest <= longestEdge {
    return PickedImage(name: name, mimeType: type.preferredMIMEType ?? "image/jpeg", data: data.base64EncodedString())
  }
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: longestEdge == 0 ? longest : min(longest, longestEdge),
  ]
  guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
    let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.85)
  else { throw RuntimeError("A photo could not be converted.") }
  return PickedImage(name: name, mimeType: "image/jpeg", data: jpeg.base64EncodedString())
}
