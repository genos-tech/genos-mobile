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
        print("PROBE \(name) | bar=\(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Write something down'")).count) | menu=\(app.menuItems.allElementsBoundByIndex.map(\.label)) buttons=\(app.buttons.allElementsBoundByIndex.prefix(16).map(\.label))")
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

    func test1Moves() {
        open("/chat/test-chat-2")
        for y in [0.25, 0.5] { hold(0.5, y); sleep(1); outside(); sleep(1) }
    }
    func test3Choose() {
        open("/chat/test-chat-2")
        hold(0.5, 0.5)
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'React with'")).element(boundBy: 1).tap(); sleep(1); say("held-reacted")
        if app.buttons["OK"].exists { app.buttons["OK"].tap(); sleep(1) }
        hold(0.5, 0.5)
        app.buttons["More reactions"].firstMatch.tap(); sleep(3); say("held-more")
    }
    func test4Choice() {
        open("/chat/test-chat-2")
        hold(0.5, 0.5)
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Remind'")).firstMatch.tap(); sleep(2); say("held-remind")
    }
    func test5Large() {
        // A message that was sent.
        open("/chat/test-chat-2", ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        say("large-field")
        hold(0.5, 0.17); say("held-large"); app.swipeUp(); sleep(1); say("held-large-end")
    }
}
