import XCTest

/// What a finger does with names such as "@Daniel Reyes" and "#KSK-214". The app is opened with
/// `genosTestNames`: see `src/features/data/test-names.ts`.
final class TouchTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)

    /// The lines of the message, from the top.
    enum Line: Int { case task, note, person, group, project }

    override func setUp() { continueAfterFailure = false }

    override func record(_ issue: XCTIssue) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.lifetime = .keepAlways
        add(picture)
        super.record(issue)
    }

    func open(_ path: String) {
        app.launchArguments = ["-genosTestSession", "1", "-genosTestNames", "1", "-genosTestPath", path]
        app.launch()
    }

    var message: XCUIElement {
        app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Visitors note'")).firstMatch
    }

    /// A message is one element for the system, so its lines are found by their place: beside the
    /// picture and under the name.
    func line(_ line: Line) -> XCUICoordinate {
        XCTAssertTrue(message.waitForExistence(timeout: 90), "the message is not there")
        sleep(1)
        return message.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: 102, dy: 38 + 22 * line.rawValue))
    }

    func openChat() {
        open("/chat/test-chat-2")
        XCTAssertTrue(message.waitForExistence(timeout: 90), "the message is not there")
        sleep(2)
    }

    func expect(_ title: String, _ what: String) {
        XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 15), what)
    }

    func back() {
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(message.waitForExistence(timeout: 15), "the way back")
    }

    func testEachNameOpensWhatItNames() {
        openChat()
        line(.task).tap()
        expect("KSK-214", "a task")
        back()
        line(.person).tap()
        expect("Profile", "a person")
        back()
        line(.group).tap()
        expect("Mention group", "a group")
        back()
        line(.project).tap()
        expect("Kiosk launch", "a project")
        XCTAssertFalse(message.exists, "a project")
        back()
        line(.note).tap()
        XCTAssertTrue(message.waitForNonExistence(withTimeout: 15), "a note")
        XCTAssertFalse(app.navigationBars["Thread"].exists, "a note")
    }

    func testAPictureOpensThePerson() {
        openChat()
        let face = message.coordinate(withNormalizedOffset: .zero)
        face.withOffset(CGVector(dx: 34, dy: 25)).tap()
        expect("Profile", "the picture beside a message")
        back()
        // Beside the picture, where a finger still means it.
        face.withOffset(CGVector(dx: 13, dy: 25)).tap()
        expect("Profile", "the edge of a picture")
        back()
        face.withOffset(CGVector(dx: 34, dy: 25)).press(forDuration: 1)
        XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 10), "the menu")
    }

    func testFingerThatStaysOrMoves() {
        openChat()
        line(.person).press(forDuration: 0.3)
        expect("Profile", "a slow tap")
        back()
        let at = line(.person)
        at.press(forDuration: 0.08, thenDragTo: at.withOffset(CGVector(dx: 3, dy: 2)))
        expect("Profile", "a tap that moves a little")
    }

    func testHoldingANameOpensTheMenu() {
        openChat()
        line(.person).press(forDuration: 1)
        XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 10), "the menu")
        XCTAssertFalse(app.navigationBars["Profile"].exists, "the menu")
    }

    func testWithTheKeyboardOpen() {
        openChat()
        app.buttons["Add emoji"].firstMatch.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: -80, dy: 16)).tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "the keyboard")
        line(.person).tap()
        expect("Profile", "a tap over the keyboard")
    }

    func testInAThread() {
        openChat()
        // Beside the words is the message itself.
        line(.person).withOffset(CGVector(dx: 250, dy: 0)).tap()
        expect("Thread", "the thread")
        line(.person).tap()
        expect("Profile", "a person in a thread")
    }

    func testInATask() {
        open("/task/test-task-214")
        let inText = app.links["@Daniel Reyes"].firstMatch
        XCTAssertTrue(inText.waitForExistence(timeout: 90), "the description")
        sleep(2)
        inText.tap()
        expect("Profile", "a person in a description")
        app.navigationBars.buttons.firstMatch.tap()
        let inComment = app.links["@Daniel"].firstMatch
        for _ in 0..<5 where !inComment.isHittable { app.swipeUp() }
        inComment.tap()
        expect("Profile", "a person in a comment")
    }
}
