import XCTest

/// What reaches the app from outside of it: the share sheet of another app, and the answer to a
/// notification. Both go through parts of the system that no test in JavaScript has.
final class OutsideTouchTests: LaunchingTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() { continueAfterFailure = false }

    func picture(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func any(_ text: String, in place: XCUIApplication) -> XCUIElement {
        place.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// The field of a chat. It is a web part, so it is no text view here.
    var message: XCUIElement { app.otherElements["Message"].firstMatch }

    func testAPageOfSafariGoesIntoAChat() {
        app.launchArguments = ["-genosTestSession", "1"]
        launch(app)
        XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 90), "the app opens")

        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        launch(safari)
        safari.open(URL(string: "https://example.com/")!)
        XCTAssertTrue(any("Example Domain", in: safari).waitForExistence(timeout: 60), "the page")
        let share = safari.buttons["ShareButton"].firstMatch
        if share.waitForExistence(timeout: 5) {
            share.tap()
        } else {
            // In the menu. The first tap can go to a tip of the system that lies over it.
            let inMenu = safari.buttons["Share"].firstMatch
            for _ in 1...3 where !inMenu.exists {
                safari.buttons["MoreMenuButton"].firstMatch.tap()
                _ = inMenu.waitForExistence(timeout: 5)
            }
            inMenu.tap()
        }
        let genos = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH 'Genos'")).firstMatch
        // The sheet draws its names first. On a busy runner its entries are not there for a finger,
        // or for a test, until much later: a longer wait costs a green run nothing.
        XCTAssertTrue(genos.waitForExistence(timeout: 180), "Genos is in the share sheet")
        let hittable = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "hittable == true"), object: genos)
        XCTAssertEqual(
            XCTWaiter.wait(for: [hittable], timeout: 60), .completed, "Genos can be tapped")
        sleep(1)
        picture("share-sheet")
        genos.tap()

        XCTAssertTrue(app.navigationBars["Share to"].waitForExistence(timeout: 30), "the app comes up")
        XCTAssertTrue(any("example.com", in: app).waitForExistence(timeout: 10), "what is shared")
        sleep(1)
        picture("share-to")
        app.buttons["Kiosk launch"].firstMatch.tap()
        let field = message
        XCTAssertTrue(field.waitForExistence(timeout: 15), "the chat")
        sleep(2)
        picture("share-in-chat")
        XCTAssertTrue(
            String(describing: field.value ?? "").contains("https://example.com/"), "its field")
    }

    /// Allows notifications. A tap on the question while it still comes in goes to the app behind
    /// it: the question stays, Home only closes it, and no notification is sent.
    func answerAlert() {
        let allow = system.buttons["Allow"].firstMatch
        guard allow.waitForExistence(timeout: 90) else { return }
        for _ in 1...3 where allow.exists {
            sleep(2)
            allow.tap()
            _ = allow.waitForNonExistence(timeout: 5)
        }
        XCTAssertFalse(allow.exists, "the question about notifications is answered")
        // Only now does the app schedule the notification, which takes a slow runner some
        // seconds, and an app that has left may be stopped before it does. It comes 25 s after.
        sleep(10)
    }

    /// To the Home screen. A press that comes while something closes is lost.
    func leaveApp() {
        XCUIDevice.shared.press(.home)
        if !app.wait(for: .runningBackground, timeout: 10), app.state == .runningForeground {
            XCUIDevice.shared.press(.home)
        }
    }

    func testANotificationIsAnswered() {
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPress", "notification"]
        launch(app)
        answerAlert()
        leaveApp()
        let banner = any("Can you open the museum tomorrow?", in: system)
        XCTAssertTrue(banner.waitForExistence(timeout: 60), "the notification")
        banner.press(forDuration: 1.5)
        // With one answer to give, the system opens its field at once.
        let send = system.buttons["Send"].firstMatch
        let reply = system.buttons["Reply"].firstMatch
        if !send.waitForExistence(timeout: 10), reply.exists { reply.tap() }
        XCTAssertTrue(send.waitForExistence(timeout: 10), "it can be answered")
        system.typeText("Yes, at nine")
        picture("reply-typed")
        send.tap()

        // Nothing listens there, so it did not get through.
        let unsent = any("Reply not sent yet", in: system)
        // A busy runner has taken more than a minute here; a longer wait costs a green run nothing.
        XCTAssertTrue(unsent.waitForExistence(timeout: 180), "that it was not sent is said")
        picture("reply-not-sent")
        unsent.tap()
        // A build of the check has no server, so nothing takes it into the app's queue here.
        XCTAssertTrue(message.waitForExistence(timeout: 30), "its chat opens")
        sleep(1)
        picture("reply-chat")
    }
}
