import Foundation

/// One picture of the screen, as the media library in the app reads it from the shared socket
/// (`LKRNScreenCapturer.m`): a small HTTP answer with a JPEG in it.
struct ScreenMessage {
    /// The library reads at most this much at once, and a shorter message would run into the next.
    static let least = 10 * 1024

    let bytes: Data

    init(jpeg: Data, width: Int, height: Int, orientation: UInt32) {
        var body = jpeg
        // What follows the end of a JPEG is passed over.
        if body.count < Self.least { body.append(Data(count: Self.least - body.count)) }
        var message = Data(
            """
            HTTP/1.1 200 OK\r
            Content-Length: \(body.count)\r
            Buffer-Width: \(width)\r
            Buffer-Height: \(height)\r
            Buffer-Orientation: \(orientation)\r
            \r

            """.utf8)
        message.append(body)
        bytes = message
    }
}

/// How large and how often: words stay readable, and the extension stays far below the 50 MB that
/// iOS allows it.
enum ScreenSize {
    static let longest = 1600.0
    static let perSecond = 10.0

    /// Never larger than the screen, and even: a video has no half pixels of colour.
    static func fit(_ width: Double, _ height: Double) -> (width: Int, height: Int) {
        let scale = min(1, longest / max(width, height, 1))
        func even(_ side: Double) -> Int { max(2, Int((side * scale / 2).rounded(.down)) * 2) }
        return (even(width), even(height))
    }
}
