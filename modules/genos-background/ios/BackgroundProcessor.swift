import CoreImage
import CoreImage.CIFilterBuiltins
import LiveKitWebRTC
import UIKit
import Vision
import livekit_react_native_webrtc

/// Every picture of the camera goes through here before it is shown or sent. The person is found on
/// the phone (Vision); the rest is blurred, or a drawing takes its place.
///
/// One rule above all: while a background is chosen, the room is never passed on. When the person
/// cannot be found the whole picture is blurred, and when even that fails it is black.
final class BackgroundProcessor: NSObject, LKRNVideoFrameProcessorDelegate {
    private let lock = NSLock()
    private var chosen = "none"

    // One picture at a time, also when two cameras are open: `work` guards what follows.
    private let work = NSLock()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private let request: VNGeneratePersonSegmentationRequest = {
        let request = VNGeneratePersonSegmentationRequest()
        request.qualityLevel = .balanced
        request.outputPixelFormat = kCVPixelFormatType_OneComponent8
        return request
    }()
    private var pool: CVPixelBufferPool?
    private var poolShape = ""
    private var drawing: (kind: String, size: CGSize, image: CIImage)?
    private lazy var black: CVPixelBuffer? = BackgroundProcessor.blackBuffer()

    func choose(_ kind: String) {
        lock.lock()
        chosen = kind
        lock.unlock()
    }

    private var kind: String {
        lock.lock()
        defer { lock.unlock() }
        return chosen
    }

    func capturer(
        _ capturer: LKRTCVideoCapturer,
        didCapture frame: LKRTCVideoFrame
    ) -> LKRTCVideoFrame {
        let kind = self.kind
        if kind == "none" { return frame }
        work.lock()
        defer { work.unlock() }
        return autoreleasepool {
            let buffer: LKRTCVideoFrameBuffer
            if let made = process(frame, kind: kind) ?? black {
                buffer = LKRTCCVPixelBuffer(pixelBuffer: made)
            } else {
                // Not even a black picture could be made. An empty one, never the room.
                buffer = LKRTCMutableI420Buffer(width: 64, height: 64)
            }
            return LKRTCVideoFrame(
                buffer: buffer,
                rotation: frame.rotation,
                timeStampNs: frame.timeStampNs
            )
        }
    }

    private func process(_ frame: LKRTCVideoFrame, kind: String) -> CVPixelBuffer? {
        guard let input = (frame.buffer as? LKRTCCVPixelBuffer)?.pixelBuffer,
            let output = newBuffer(like: input)
        else { return nil }
        // The camera's pictures lie on their side. Upright, a person is found and a drawing fits.
        let turn: CGImagePropertyOrientation
        let back: CGImagePropertyOrientation
        switch frame.rotation.rawValue {
        case 90: (turn, back) = (.right, .left)
        case 180: (turn, back) = (.down, .down)
        case 270: (turn, back) = (.left, .right)
        default: (turn, back) = (.up, .up)
        }
        let upright = CIImage(cvPixelBuffer: input).oriented(turn)
        // First the colours' description: Core Image writes by it.
        CVBufferPropagateAttachments(input, output)
        context.render(composed(upright, kind: kind).oriented(back), to: output)
        return output
    }

    private func composed(_ upright: CIImage, kind: String) -> CIImage {
        let size = upright.extent.size
        let side = max(size.width, size.height)
        let handler = VNImageRequestHandler(ciImage: upright, options: [:])
        guard (try? handler.perform([request])) != nil,
            let found = request.results?.first?.pixelBuffer
        else { return blurred(upright, sigma: side * 0.05) }
        let mask = CIImage(cvPixelBuffer: found)
        let blend = CIFilter.blendWithRedMask()
        blend.inputImage = upright
        blend.backgroundImage =
            kind == "blur"
            ? blurred(upright, sigma: side * 0.015)
            : picture(kind, size: size) ?? blurred(upright, sigma: side * 0.05)
        blend.maskImage = mask.transformed(
            by: CGAffineTransform(
                scaleX: size.width / mask.extent.width,
                y: size.height / mask.extent.height
            )
        )
        return blend.outputImage?.cropped(to: upright.extent)
            ?? blurred(upright, sigma: side * 0.05)
    }

    private func blurred(_ image: CIImage, sigma: CGFloat) -> CIImage {
        image.clampedToExtent().applyingGaussianBlur(sigma: sigma).cropped(to: image.extent)
    }

    /// The drawing of that name, filling the picture from its middle.
    private func picture(_ kind: String, size: CGSize) -> CIImage? {
        if let drawing, drawing.kind == kind, drawing.size == size { return drawing.image }
        guard let source = UIImage(named: "genos-background-\(kind)")?.cgImage else { return nil }
        let image = CIImage(cgImage: source)
        let scale = max(size.width / image.extent.width, size.height / image.extent.height)
        let scaled = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        let filled =
            scaled
            .transformed(
                by: CGAffineTransform(
                    translationX: (size.width - scaled.extent.width) / 2,
                    y: (size.height - scaled.extent.height) / 2
                )
            )
            .cropped(to: CGRect(origin: .zero, size: size))
        drawing = (kind, size, filled)
        return filled
    }

    /// A buffer of the same size and kind as the camera's.
    private func newBuffer(like input: CVPixelBuffer) -> CVPixelBuffer? {
        let width = CVPixelBufferGetWidth(input)
        let height = CVPixelBufferGetHeight(input)
        let format = CVPixelBufferGetPixelFormatType(input)
        let shape = "\(width)x\(height) \(format)"
        if shape != poolShape {
            let attributes: [CFString: Any] = [
                kCVPixelBufferWidthKey: width,
                kCVPixelBufferHeightKey: height,
                kCVPixelBufferPixelFormatTypeKey: format,
                kCVPixelBufferIOSurfacePropertiesKey: [String: Any](),
            ]
            pool = nil
            CVPixelBufferPoolCreate(nil, nil, attributes as CFDictionary, &pool)
            poolShape = shape
        }
        guard let pool else { return nil }
        var buffer: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
        return buffer
    }

    private static func blackBuffer() -> CVPixelBuffer? {
        var buffer: CVPixelBuffer?
        let attributes: [CFString: Any] = [kCVPixelBufferIOSurfacePropertiesKey: [String: Any]()]
        CVPixelBufferCreate(
            nil, 64, 64, kCVPixelFormatType_32BGRA, attributes as CFDictionary, &buffer)
        if let buffer {
            CVPixelBufferLockBaseAddress(buffer, [])
            memset(CVPixelBufferGetBaseAddress(buffer), 0, CVPixelBufferGetDataSize(buffer))
            CVPixelBufferUnlockBaseAddress(buffer, [])
        }
        return buffer
    }
}
