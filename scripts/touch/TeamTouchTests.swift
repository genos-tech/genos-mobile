import XCTest

/// A person in several teams, with a finger: the button in the bar is a view of the app's own
/// inside a system part, so only a real touch shows that it can be tapped and held.
final class TeamTouchTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    let first = "Kiosk Works"
    let second = "Lindholm Museum, visitor services"

    override func setUp() { continueAfterFailure = false }

    override func record(_ issue: XCTIssue) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.lifetime = .keepAlways
        add(picture)
        super.record(issue)
    }

    func open() {
        app.launchArguments = ["-genosTestSession", "1", "-genosTestTeams", "1"]
        app.launch()
        XCTAssertTrue(account(first).waitForExistence(timeout: 90), "the button says the team")
        sleep(2)
    }

    func account(_ team: String) -> XCUIElement { app.buttons["Account, \(team)"].firstMatch }

    /// In the list a team is a row whose name can have more after it.
    func row(_ team: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", team)).firstMatch
    }

    func testHoldingTheButtonChangesTheTeam() {
        open()
        account(first).press(forDuration: 1)
        XCTAssertTrue(app.navigationBars["Switch team"].waitForExistence(timeout: 10), "the list")
        row(second).tap()
        XCTAssertTrue(account(second).waitForExistence(timeout: 15), "the other team")
        XCTAssertFalse(app.navigationBars["Switch team"].exists, "the list is gone")
        // The new screens take touches: nothing of the ones before lies over them.
        app.tabBars.buttons["Inbox"].tap()
        XCTAssertTrue(app.navigationBars["Inbox"].waitForExistence(timeout: 10), "a tab")
    }

    func testAccountLeadsToTheList() {
        open()
        account(first).tap()
        let team = app.buttons["Team, \(first)"].firstMatch
        XCTAssertTrue(team.waitForExistence(timeout: 10), "Account")
        team.tap()
        XCTAssertTrue(app.navigationBars["Switch team"].waitForExistence(timeout: 10), "the list")
        row(second).tap()
        XCTAssertTrue(account(second).waitForExistence(timeout: 15), "the other team")
        XCTAssertFalse(app.buttons["Sign out"].exists, "Account is gone too")
    }
}
