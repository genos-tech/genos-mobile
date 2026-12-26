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

    func launch(_ set: String) {
        app.launchArguments = ["-genosTestSession", "1", "-genosProbe", set]
        app.launch()
    }

    func openList() {
        let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.001))
        top.press(
            forDuration: 0.1,
            thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.9)))
    }

    func show(_ set: String, _ variant: String) {
        launch(set)
        for label in ["Allow", "許可"] {
            let allow = springboard.buttons[label]
            if allow.waitForExistence(timeout: 3) {
                allow.tap()
                break
            }
        }
        XCUIDevice.shared.press(.home)
        // The first banner, as it arrives over the home screen.
        let banner = springboard.otherElements["NotificationShortLookView"].firstMatch
        let came = banner.waitForExistence(timeout: 25)
        sleep(1)
        picture("\(variant)-\(set)-1banner")
        NSLog("banner seen %d", came ? 1 : 0)
        // All are delivered and the last banner is gone.
        sleep(22)
        openList()
        sleep(3)
        picture("\(variant)-\(set)-2list")
        // Older ones, when the list is longer than the screen.
        springboard.swipeUp()
        sleep(2)
        picture("\(variant)-\(set)-3more")
        XCUIDevice.shared.press(.home)
        app.terminate()
        sleep(1)
        launch("dump")
        sleep(5)
        app.terminate()
        sleep(1)
    }

    func testNotifications() {
        let variant = ProcessInfo.processInfo.environment["PROBE_VARIANT"] ?? "light"
        let sets = (ProcessInfo.processInfo.environment["PROBE_SETS"] ?? "written,rest")
        for set in sets.split(separator: ",") { show(String(set), variant) }
    }
}
