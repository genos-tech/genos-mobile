import CoreImage
import CoreMedia
import ImageIO
import ReplayKit

/// Sends the phone's screen to the app while the person shares it in a call (MIP-4053). iOS runs this
/// next to the app, gives it each picture of the screen, and shows its own red sign meanwhile. The
/// pictures go to the app only, through the folder the two share, and are kept nowhere.
final class ScreenHandler: RPBroadcastSampleHandler {
    private let line = ScreenLine()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private let colors = CGColorSpaceCreateDeviceRGB()
    private let queue = DispatchQueue(label: "genos.screen.pictures")
    private var again: DispatchSourceTimer?
    private var last: ScreenMessage?
    private var lastAt = Date.distantPast
    private var over = false

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        ScreenSignal.listen(to: [.end, .refuse]) { [weak self] signal in
            self?.stop(signal == .refuse ? Self.noCall : nil)
        }
        guard let folder = ScreenSignal.folder else { return stop(Self.noCall) }
        line.onEnd = { [weak self] in self?.stop(nil) }
        ScreenSignal.started.send()
        // The app opens it when the call has taken the screen.
        line.open(folder.appendingPathComponent("rtc_SSFD").path, within: 10) { [weak self] isOpen in
            if !isOpen { self?.stop(Self.noCall) }
        }
        repeatLast()
    }

    override func broadcastFinished() {
        queue.sync { over = true }
        again?.cancel()
        line.close()
        ScreenSignal.stopped.send()
    }

    override func processSampleBuffer(
        _ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType
    ) {
        // The sound of the phone and its microphone are not sent: the call has its own.
        guard sampleBufferType == .video, line.isFree,
            let picture = CMSampleBufferGetImageBuffer(sampleBuffer)
        else { return }
        let turned = CMGetAttachment(
            sampleBuffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil)
        let orientation = (turned as? NSNumber)?.uint32Value ?? 1
        // iOS takes the picture back when this returns.
        queue.sync {
            guard !over, Date().timeIntervalSince(lastAt) >= 1 / ScreenSize.perSecond else { return }
            autoreleasepool {
                guard let message = message(of: picture, orientation) else { return }
                put(message)
            }
        }
    }

    private func put(_ message: ScreenMessage) {
        last = message
        lastAt = Date()
        line.send(message)
    }

    /// A screen on which nothing moves gives no pictures, and who joins then would see none.
    private func repeatLast() {
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 1, repeating: 1)
        timer.setEventHandler { [weak self] in
            guard let self, !self.over, let last = self.last,
                Date().timeIntervalSince(self.lastAt) >= 1
            else { return }
            self.put(last)
        }
        again = timer
        timer.resume()
    }

    private func message(of picture: CVPixelBuffer, _ orientation: UInt32) -> ScreenMessage? {
        let image = CIImage(cvPixelBuffer: picture)
        let (width, height) = ScreenSize.fit(
            Double(image.extent.width), Double(image.extent.height))
        let small = image.transformed(
            by: CGAffineTransform(
                scaleX: CGFloat(width) / image.extent.width,
                y: CGFloat(height) / image.extent.height))
        let quality = CIImageRepresentationOption(
            rawValue: kCGImageDestinationLossyCompressionQuality as String)
        return context.jpegRepresentation(of: small, colorSpace: colors, options: [quality: 0.7])
            .map { ScreenMessage(jpeg: $0, width: width, height: height, orientation: orientation) }
    }

    private static var noCall: String {
        ScreenSignal.noCall ?? "Open a huddle in Genos first. Then share your screen."
    }

    /// `why`: iOS shows it. Without one it says nothing: the person stopped it themselves, or the
    /// call is over, and the app says that.
    private func stop(_ why: String?) {
        let isFirst = queue.sync {
            defer { over = true }
            return !over
        }
        guard isFirst else { return }
        again?.cancel()
        line.close()
        ScreenSignal.stopped.send()
        guard let why else {
            // Swift does not let the reason be left out, and iOS then shows "nil" to the person.
            perform(NSSelectorFromString("finishBroadcastWithError:"), with: nil)
            return
        }
        finishBroadcastWithError(
            NSError(domain: "dev.genosai.screen", code: 1, userInfo: [NSLocalizedDescriptionKey: why]))
    }
}
