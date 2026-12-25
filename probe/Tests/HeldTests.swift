import XCTest

/// Messages held by a real finger.
final class HeldTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    override func setUp() { continueAfterFailure = true }

    func open(_ path: String, _ more: [String] = []) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", path] + more
        app.launch()
        _ = app.buttons["Add to your message"].waitForExistence(timeout: 60)
        sleep(3)
    }
    func say(_ name: String) {
        print("PROBE \(name) | menu=\(app.menuItems.allElementsBoundByIndex.map(\.label)) buttons=\(app.buttons.allElementsBoundByIndex.prefix(16).map(\.label))")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }
    func hold(_ x: CGFloat, _ y: CGFloat) {
        app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).press(forDuration: 0.8)
        sleep(1)
    }
    func outside() {
        // Beside the menu, where the chat is seen.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.9)).tap()
        sleep(1)
    }

    func test1Places() {
        open("/chat/test-chat-2"); say("held-before")
        hold(0.5, 0.25); say("held-first"); outside(); say("held-first-back")
        hold(0.5, 0.5); say("held-middle"); outside()
        hold(0.5, 0.82); say("held-last"); outside(); say("held-last-back")
    }
    func test2Keyboard() {
        open("/chat/test-chat-2")
        app.textViews.firstMatch.tap(); sleep(1)
        app.textViews.firstMatch.typeText("Half a thought"); sleep(1); say("held-typing")
        hold(0.5, 0.35); say("held-over-keyboard"); outside(); sleep(1); say("held-typing-again")
    }
    func test3Choose() {
        open("/chat/test-chat-2")
        hold(0.5, 0.5)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'React with'")).element(boundBy: 1).tap(); sleep(1); say("held-reacted")
        hold(0.5, 0.5)
        app.buttons["More reactions"].firstMatch.tap(); sleep(3); say("held-more")
    }
    func test4Large() {
        open("/chat/test-chat-2", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        hold(0.5, 0.4); say("held-large"); app.swipeUp(); sleep(1); say("held-large-end")
    }
    func test5Turned() {
        open("/chat/test-chat-2", ["-RCTI18nUtil_allowRTL", "YES", "-RCTI18nUtil_forceRTL", "YES", "-AppleTextDirection", "YES", "-NSForceRightToLeftWritingDirection", "YES"])
        hold(0.5, 0.4); say("held-turned")
    }
}
