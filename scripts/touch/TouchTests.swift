import XCTest

/// Probe only: photographs the notifications the app posted (`PushProbe.swift`).
final class TouchTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func picture(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func show(_ set: String, _ variant: String) {
        app.launchArguments = ["-genosTestSession", "1", "-genosProbe", set]
        app.launch()
        let allow = springboard.buttons["Allow"]
        if allow.waitForExistence(timeout: 8) { allow.tap() }
        XCUIDevice.shared.press(.home)
        // The first banner, as it arrives over the home screen.
        sleep(8)
        picture("\(variant)-\(set)-banner")
        sleep(9)
        // The notification centre: down from the top, left of the island.
        let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.001))
        top.press(
            forDuration: 0.1,
            thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.9)))
        sleep(3)
        picture("\(variant)-\(set)-list")
        XCUIDevice.shared.press(.home)
        app.terminate()
        sleep(1)
    }

    func testNotifications() {
        let variant = ProcessInfo.processInfo.environment["PROBE_VARIANT"] ?? "light"
        let sets = (ProcessInfo.processInfo.environment["PROBE_SETS"] ?? "written,rest")
        for set in sets.split(separator: ",") { show(String(set), variant) }
    }
}
