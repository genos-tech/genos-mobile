import XCTest

/// "#" and "@" in a message, with a real finger.
final class NameTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)

    override func setUp() { continueAfterFailure = true }

    func say(_ name: String) {
        let bars = app.navigationBars.allElementsBoundByIndex.map { $0.identifier }
        let buttons = app.buttons.allElementsBoundByIndex.prefix(14).map { $0.label }
        print("PROBE \(name) | state=\(app.state.rawValue) bars=\(bars) buttons=\(buttons)")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// The message, and the place of one of its lines.
    func line(_ index: Int, _ x: CGFloat = 40) -> XCUICoordinate? {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", "/chat/test-chat-2"]
        app.launch()
        let row = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Visitors note'")).firstMatch
        guard row.waitForExistence(timeout: 60) else {
            print("PROBE no row\n\(app.debugDescription)")
            return nil
        }
        sleep(3)
        if index == 0 { print("PROBE row \(row.frame) \(row.label)") }
        // Beside the picture, under the line with the name.
        return row.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: 16 + 36 + 10 + x, dy: 7 + 20 + 11 + 22 * CGFloat(index)))
    }

    func testTaps() {
        for (index, name) in ["task", "note", "person", "link"].enumerated() {
            guard let at = line(index) else { return }
            at.tap()
            sleep(2)
            say("tap-\(name)")
        }
    }

    /// A finger stays a moment, and moves a little.
    func testFinger() {
        guard let at = line(0) else { return }
        at.press(forDuration: 0.12)
        sleep(2)
        say("finger-still")
        guard let again = line(0) else { return }
        again.press(forDuration: 0.08, thenDragTo: again.withOffset(CGVector(dx: 3, dy: 2)))
        sleep(2)
        say("finger-moves")
        guard let slow = line(0) else { return }
        slow.press(forDuration: 0.3)
        sleep(2)
        say("finger-slow")
    }

    func testHold() {
        guard let at = line(0) else { return }
        at.press(forDuration: 1)
        sleep(1)
        say("hold-task")
    }

    /// Beside the words, on the message itself.
    func testRow() {
        guard let at = line(0, 290) else { return }
        at.tap()
        sleep(2)
        say("tap-row")
    }

    /// With the keyboard up.
    func testKeyboard() {
        guard line(0) != nil else { return }
        let field = app.textViews.firstMatch
        guard field.exists else { print("PROBE no field"); return }
        field.tap()
        sleep(2)
        let row = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Visitors note'")).firstMatch
        let at = row.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: 102, dy: 38))
        say("keyboard-before")
        at.tap()
        sleep(2)
        say("keyboard-tap-1")
    }
}
