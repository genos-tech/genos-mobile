import XCTest

/// The menus opened with real taps.
final class MenuTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)

    override func setUp() { continueAfterFailure = true }

    func open(_ path: String, _ more: [String] = []) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", path] + more
        app.launch()
    }
    func say(_ name: String) {
        print("PROBE \(name) | buttons=\(app.buttons.allElementsBoundByIndex.map { "\($0.label)=\($0.value ?? "")" })")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func test1AddFiles() {
        open("/chat/test-chat-2")
        let plus = app.buttons["Add to your message"]
        guard plus.waitForExistence(timeout: 60) else { print("PROBE no plus\n\(app.debugDescription)"); return }
        sleep(2)
        plus.tap()
        sleep(1)
        say("plus-open")
        // Outside.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
        sleep(1)
        say("plus-closed-by-tap-outside")
        plus.tap()
        sleep(1)
        app.buttons["Files"].firstMatch.tap()
        sleep(3)
        say("plus-files-chosen")
    }

    func test2Unsent() {
        open("/chat/test-chat-2")
        guard app.buttons["Add to your message"].waitForExistence(timeout: 60) else { return }
        sleep(2)
        let row = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Not sent. Tap'")).firstMatch
        print("PROBE row exists=\(row.exists) \(row.label) frame=\(row.frame)")
        row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
        sleep(1)
        say("unsent-by-row")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        sleep(1)
        // On the red line itself, at the end of the row.
        row.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.88)).tap()
        sleep(1)
        say("unsent-by-line")
        app.buttons["Delete"].firstMatch.tap()
        sleep(2)
        say("unsent-deleted")
    }
}
