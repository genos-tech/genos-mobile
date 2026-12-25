import XCTest

/// Rows moved by a real finger.
final class SwipeTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    override func setUp() { continueAfterFailure = true }

    func open(_ path: String, _ more: [String] = []) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", path] + more
        app.launch()
    }
    func say(_ name: String) {
        print("PROBE \(name) | buttons=\(app.buttons.allElementsBoundByIndex.prefix(30).map(\.label))")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
    func row(_ text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }
    /// Points, from a place in the row; `hold` keeps the finger there at the end.
    func drag(_ row: XCUIElement, from: CGFloat, by: CGFloat, down: CGFloat = 0, hold: Double = 0.4) {
        let start = row.coordinate(withNormalizedOffset: CGVector(dx: from, dy: 0.5))
        start.press(forDuration: 0.02, thenDragTo: start.withOffset(CGVector(dx: by, dy: down)), withVelocity: 500, thenHoldForDuration: hold)
        sleep(1)
    }
    func listed(_ path: String, _ screen: String) -> [XCUIElement] {
        open(path)
        _ = app.buttons.firstMatch.waitForExistence(timeout: 60)
        sleep(3)
        say("\(screen)-start")
        return app.buttons.allElementsBoundByIndex.filter { $0.frame.width > 250 && $0.frame.minY > 150 && $0.frame.maxY < 760 }
    }

    func test1Chats() {
        let rows = listed("/", "chats")
        guard rows.count > 2 else { print("PROBE no chats"); return }
        for one in rows { print("PROBE chat row \(one.frame) \(one.label)") }
        let second = rows[1]
        drag(second, from: 0.8, by: -170); say("chats-short-left")
        // A tap on the open row closes it and opens nothing.
        second.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5)).tap(); sleep(1); say("chats-closed-by-tap")
        drag(second, from: 0.8, by: -170)
        app.swipeUp(); sleep(1); say("chats-closed-by-scroll")
        app.swipeDown(); sleep(1)
        // Mostly down: it scrolls and no row moves.
        drag(rows[2], from: 0.6, by: -40, down: -200); say("chats-scrolled")
        app.swipeDown(); sleep(1)
        if let unread = rows.first(where: { $0.label.contains("unread") }) {
            let name = unread.label
            drag(unread, from: 0.2, by: 300); say("chats-long-right-read")
            print("PROBE unread before: \(name)")
        }
        drag(second, from: 0.9, by: -330); say("chats-long-left-mute")
        app.buttons["OK"].firstMatch.tap(); sleep(1)
        second.press(forDuration: 1.2); sleep(1); say("chats-held")
    }
    func test2Inbox() {
        let rows = listed("/inbox", "inbox")
        for one in rows { print("PROBE inbox row \(one.frame) \(one.label)") }
        guard let one = rows.first(where: { $0.label.hasPrefix("New") }) else { print("PROBE no new row"); return }
        drag(one, from: 0.8, by: -110); say("inbox-short-left")
        app.staticTexts["Remind me"].firstMatch.tap(); sleep(2); say("inbox-remind")
        app.buttons["Close"].firstMatch.tap(); sleep(2)
        drag(one, from: 0.2, by: 300); say("inbox-long-right-done")
    }
    func test3Tasks() {
        let rows = listed("/tasks", "tasks")
        for one in rows { print("PROBE task row \(one.frame) \(one.label)") }
        guard let one = rows.first(where: { $0.label.contains("-2") }) else { print("PROBE no task"); return }
        drag(one, from: 0.2, by: 110); say("tasks-short-right")
        one.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap(); sleep(1)
        drag(one, from: 0.2, by: 300, hold: 0.1); say("tasks-long-right-undo")
        app.buttons["Undo"].firstMatch.tap(); sleep(1); say("tasks-undone")
        drag(one, from: 0.9, by: -300); sleep(1); say("tasks-long-left-due")
        app.buttons["Close"].firstMatch.tap(); sleep(2)
        one.press(forDuration: 1.2); sleep(1); say("tasks-held")
    }
    func test4Flagged() {
        let rows = listed("/flagged", "flagged")
        for one in rows { print("PROBE flagged row \(one.frame) \(one.label)") }
        guard rows.count > 1 else { return }
        drag(rows[1], from: 0.2, by: 110); say("flagged-short-right")
        rows[1].coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap(); sleep(1)
        drag(rows[1], from: 0.3, by: 280); say("flagged-long-right")
        if app.buttons["OK"].exists { app.buttons["OK"].tap(); sleep(1) }
        // From the edge: back.
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.002, dy: 0.45))
        edge.press(forDuration: 0.02, thenDragTo: edge.withOffset(CGVector(dx: 330, dy: 0))); sleep(2); say("flagged-edge-back")
    }
    func test5Turned() {
        open("/", ["-RCTI18nUtil_allowRTL", "YES", "-RCTI18nUtil_forceRTL", "YES", "-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES"])
        _ = app.buttons.firstMatch.waitForExistence(timeout: 60); sleep(3)
        let rows = app.buttons.allElementsBoundByIndex.filter { $0.frame.width > 250 && $0.frame.minY > 150 && $0.frame.maxY < 760 }
        guard rows.count > 1 else { print("PROBE no turned rows"); return }
        drag(rows[1], from: 0.2, by: 170); say("turned-short-right")
    }
}
