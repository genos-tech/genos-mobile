import XCTest

/// What a finger does with names such as "@Daniel Reyes" and "#KSK-214". The app is opened with
/// `genosTestNames`: see `src/features/data/test-names.ts`.
final class TouchTests: LaunchingTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)

    /// The lines of the message, from the top.
    enum Line: Int { case task, note, person, group, project }

    override func setUp() { continueAfterFailure = false }

    func picture(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func open(_ path: String) {
        app.launchArguments = ["-genosTestSession", "1", "-genosTestNames", "1", "-genosTestPath", path]
        launch(app)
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
            .withOffset(CGVector(dx: 102, dy: 35 + 22 * line.rawValue))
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
        XCTAssertTrue(message.waitForNonExistence(timeout: 15), "a note")
        XCTAssertFalse(app.navigationBars["Replies"].exists, "a note")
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
        expect("Replies", "the thread")
        line(.person).tap()
        expect("Profile", "a person in a thread")
    }

    /// The bars at the bottom keep their place, and the end of a list can be read above them.
    func testTheBarsStayAtTheEndOfAList() {
        for (path, tab, last) in [
            ("/", "Chats", "Front desk"), ("/tasks", "Tasks", nil), ("/inbox", "Inbox", nil),
            ("/notes", "Notes", nil), ("/project/1", "Chats", nil),
        ] as [(String, String, String?)] {
            open(path)
            // In Chats it is a small button with fewer words.
            let line = app.descendants(matching: .any)
                .matching(
                    NSPredicate(
                        format: "label CONTAINS 'Write something down' OR label == 'Write down'")
                ).firstMatch
            let there = line.waitForExistence(timeout: 90)
            if !there { print(app.debugDescription) }
            XCTAssertTrue(there, path)
            sleep(2)
            let bar = app.tabBars.buttons[tab].firstMatch
            let before = (bar.frame, line.frame)
            for _ in 0..<4 { app.swipeUp() }
            sleep(1)
            picture("end-of-\(path == "/" ? "chats" : String(path.split(separator: "/")[0]))")
            XCTAssertTrue(bar.isHittable, "the tab bar on \(path)")
            XCTAssertEqual(bar.frame, before.0, "the tab bar on \(path)")
            XCTAssertEqual(line.frame, before.1, "the line of Genos on \(path)")
            guard let last else { continue }
            let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", last)).firstMatch
            XCTAssertLessThanOrEqual(row.frame.maxY, line.frame.minY, "the last row on \(path)")
        }
    }

    /// The second of two messages in a row shows no name. Held, it says who wrote it and when.
    func testHoldingAMessageOfAGroup() {
        open("/chat/test-chat-8")
        let second = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'top drawer'")).firstMatch
        XCTAssertTrue(second.waitForExistence(timeout: 90), "the message")
        sleep(2)
        picture("group")
        second.press(forDuration: 1)
        XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 10), "the menu")
        sleep(1)
        picture("group-held")
    }

    /// A row of the Inbox that is read already. Held, its menu has "Unread": it was empty.
    func testHoldingAReadRowOfTheInbox() {
        app.launchArguments = [
            "-genosTestSession", "1", "-genosTestInbox", "activities",
            "-genosTestPath", "/inbox?view=updates",
        ]
        launch(app)
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Daniel Reyes'"))
            .firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 90), "the read row")
        sleep(2)
        // The chip over the list has the same word.
        let unread = app.buttons.matching(NSPredicate(format: "label == 'Unread'"))
        let before = unread.count
        row.press(forDuration: 1)
        sleep(2)
        picture("inbox-read-held")
        XCTAssertTrue(
            app.collectionViews.buttons["Unread"].exists || unread.count > before,
            "the menu of the held row")
    }

    func button(_ part: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func press(_ part: String) {
        let one = button(part)
        XCTAssertTrue(one.waitForExistence(timeout: 90), part)
        for _ in 0..<4 where !one.isHittable { app.swipeUp() }
        sleep(1)
        one.tap()
    }

    func testAPersonSetsTheirStatusAndProfile() {
        open("/person/test-user")
        press("Working from home")
        expect("What I’m doing", "the status")
        press("Coffee Break")
        picture("status-chosen")
        app.navigationBars["What I’m doing"].buttons["Save"].tap()
        expect("Profile", "back on the page")
        XCTAssertTrue(button("Coffee Break").waitForExistence(timeout: 10), "the new status")
        app.navigationBars["Profile"].buttons["Edit"].tap()
        expect("Edit profile", "the form")
        sleep(2)  // a tap while the sheet still moves opens no keyboard
        let title = app.textFields["Job title"]
        title.tap()
        title.typeText(" of signs")
        picture("edit-profile-keyboard")
        app.navigationBars["Edit profile"].buttons["Save"].tap()
        expect("Profile", "back on the page")
        let line = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'of signs'")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 10), "the new job title")
        picture("own-page-changed")
    }

    func testAnEditorChangesTheTeam() {
        open("/invite")
        let field = app.textViews["Email addresses"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 90), "the field")
        sleep(1)
        field.tap()
        field.typeText("ines@example.com tom@example.com")
        picture("invite-keyboard")
        app.navigationBars.buttons["Send"].firstMatch.tap()
        let sent = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Invite sent'")).firstMatch
        XCTAssertTrue(sent.waitForExistence(timeout: 10), "what became of them")

        open("/person/Ben%20Okafor")
        press("Remove from the team")
        XCTAssertTrue(app.alerts.firstMatch.waitForExistence(timeout: 10), "the question")
        sleep(1)
        picture("remove-question")
        app.alerts.buttons["Cancel"].tap()
        press("Role")
        press("Editor")
        let role = app.buttons.matching(
            NSPredicate(format: "label == 'Role' AND value == 'Editor'")
        ).firstMatch
        XCTAssertTrue(role.waitForExistence(timeout: 10), "the new role")
        picture("role-changed")

        open("/person/Ben%20Okafor")
        press("Remove from the team")
        press("Remove, keep")
        XCTAssertTrue(
            app.navigationBars["Profile"].waitForNonExistence(timeout: 10), "the page closes")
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

    /// What an AI app wrote gets into the field with one tap, and a second tap at the same place
    /// sends nothing.
    func testADraftOfAnAppIsNotSentByATapOnTheCard() {
        app.launchArguments = [
            "-genosTestSession", "1", "-genosTestDrafts", "claude",
            "-genosTestPath", "/chat/test-chat-2",
        ]
        launch(app)
        let use = app.buttons["Put in box"].firstMatch
        XCTAssertTrue(use.waitForExistence(timeout: 90), "the draft")
        sleep(2)
        use.doubleTap()
        let source = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == 'Draft from Claude'")).firstMatch
        XCTAssertTrue(source.waitForExistence(timeout: 10), "the words are in the field")
        sleep(2)
        XCTAssertTrue(source.exists, "nothing was sent")
        picture("draft-used")
    }
}
