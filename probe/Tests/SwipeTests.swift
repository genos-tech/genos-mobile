import XCTest

/// Rows moved by a real finger. By place: an open row is no button any more, so its number moves on.
final class SwipeTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    override func setUp() { continueAfterFailure = true }

    func open(_ path: String, _ more: [String] = []) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", path] + more
        app.launch()
        _ = app.buttons.firstMatch.waitForExistence(timeout: 60)
        sleep(3)
    }
    func say(_ name: String) {
        print("PROBE \(name) | buttons=\(app.buttons.allElementsBoundByIndex.prefix(24).map { String($0.label.prefix(40)) })")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
    func frame(_ text: String) -> CGRect {
        let one = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        guard one.exists else { print("PROBE no row \(text)"); return CGRect(x: 0, y: 400, width: 402, height: 60) }
        return one.frame
    }
    func at(_ row: CGRect, _ share: CGFloat) -> XCUICoordinate {
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: row.minX + row.width * share, dy: row.midY))
    }
    func drag(_ row: CGRect, from: CGFloat, by: CGFloat, down: CGFloat = 0, hold: Double = 0.4) {
        let start = at(row, from)
        start.press(forDuration: 0.02, thenDragTo: start.withOffset(CGVector(dx: by, dy: down)), withVelocity: 500, thenHoldForDuration: hold)
        sleep(1)
    }
    func fine() { if app.buttons["OK"].exists { app.buttons["OK"].firstMatch.tap(); sleep(1) } }

    func test1Chats() {
        open("/")
        let first = frame("Design review"), second = frame("Ben Okafor. 2"), third = frame("Aleksandra")
        drag(first, from: 0.8, by: -170); say("chats-open")
        at(first, 0.1).tap(); sleep(1); say("chats-closed-by-tap-on-it")
        drag(first, from: 0.8, by: -170)
        at(second, 0.5).tap(); sleep(1); say("chats-closed-by-tap-beside")
        drag(first, from: 0.8, by: -170)
        drag(third, from: 0.8, by: -170); say("chats-another-open")
        drag(second, from: 0.6, by: -10, down: -200); say("chats-closed-by-scroll")
        app.swipeDown(); sleep(2)
        drag(second, from: 0.6, by: -40, down: -200); say("chats-scrolled")
        app.swipeDown(); sleep(2)
        drag(second, from: 0.2, by: 300); say("chats-long-right-read"); fine()
        drag(third, from: 0.9, by: -330); say("chats-long-left"); fine()
        at(third, 0.5).press(forDuration: 1.2); sleep(1); say("chats-held")
        at(CGRect(x: 0, y: 60, width: 402, height: 20), 0.5).tap(); sleep(1)
        at(third, 0.5).tap(); sleep(2); say("chats-opened-by-tap")
    }
    func test2Inbox() {
        open("/inbox")
        let mention = frame("Ben Okafor mentioned you")
        drag(mention, from: 0.8, by: -110); say("inbox-open")
        // The action, where it is seen.
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 345, dy: mention.midY)).tap(); sleep(2); say("inbox-remind")
        if app.buttons["Close"].exists { app.buttons["Close"].firstMatch.tap(); sleep(2) }
        drag(mention, from: 0.2, by: 300); say("inbox-long-right-done"); fine()
    }
    func test3Tasks() {
        open("/tasks")
        let one = frame("KSK-203")
        drag(one, from: 0.2, by: 110); say("tasks-open")
        at(one, 0.95).tap(); sleep(1); say("tasks-closed")
        drag(one, from: 0.2, by: 300, hold: 0.1); say("tasks-long-right"); 
        if app.buttons["Undo"].exists { app.buttons["Undo"].firstMatch.tap(); sleep(1); say("tasks-undone") }
        fine()
        drag(one, from: 0.9, by: -300); sleep(1); say("tasks-long-left-due")
    }
    func test4Flagged() {
        open("/flagged")
        let one = frame("佐藤 美咲, Kiosk")
        drag(one, from: 0.2, by: 110); say("flagged-open")
        at(one, 0.95).tap(); sleep(1); say("flagged-closed")
        drag(one, from: 0.3, by: 280); say("flagged-long-right"); fine()
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.002, dy: 0.45))
        edge.press(forDuration: 0.02, thenDragTo: edge.withOffset(CGVector(dx: 330, dy: 0))); sleep(2); say("flagged-edge-back")
    }
    func test5Turned() {
        // Whether the big title is only turned over by the switches of the pretended language.
        open("/", ["-RCTI18nUtil_allowRTL", "YES", "-RCTI18nUtil_forceRTL", "YES"]); say("turned-by-app-only")
        open("/", ["-AppleLanguages", "(ar)", "-AppleLocale", "ar_EG", "-RCTI18nUtil_allowRTL", "YES", "-RCTI18nUtil_forceRTL", "YES"]); say("turned-arabic")
    }
    func test6Search() {
        for (path, word) in [("/", "demo"), ("/tasks", "ticket"), ("/notes", "visit")] {
            open(path)
            app.buttons["Search"].firstMatch.tap(); sleep(2)
            say("search-opened\(path.replacingOccurrences(of: "/", with: "-"))")
            app.typeText(word); sleep(3)
            say("search-typed\(path.replacingOccurrences(of: "/", with: "-"))")
            if app.buttons["Cancel"].exists { app.buttons["Cancel"].firstMatch.tap() } else if app.buttons["Close"].exists { app.buttons["Close"].firstMatch.tap() }
            sleep(2)
            say("search-closed\(path.replacingOccurrences(of: "/", with: "-"))")
        }
    }
}
