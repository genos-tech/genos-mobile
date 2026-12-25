import XCTest

/// The day sheet and the sheets with a system bar, with real taps.
final class DateTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    override func setUp() { continueAfterFailure = true }

    func open(_ path: String) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1", "-genosTestPath", path]
        app.launch()
    }
    func say(_ name: String) {
        print("PROBE \(name) | bar=\(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Write something down'")).count) | buttons=\(app.buttons.allElementsBoundByIndex.map(\.label))")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func test1Due() {
        open("/task/test-task-214")
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Due date'")).firstMatch
        guard row.waitForExistence(timeout: 60) else { print("PROBE no due row"); return }
        print("PROBE due before: \(row.label)")
        row.tap(); sleep(2); say("due-open")
        app.buttons["Tomorrow"].firstMatch.tap(); sleep(2)
        print("PROBE due after Tomorrow: \(row.label)")
        row.tap(); sleep(2)
        // Another month, then a day of it.
        app.buttons["Next Month"].firstMatch.tap(); sleep(1); say("due-next-month")
        app.datePickers.firstMatch.buttons.element(boundBy: 16).tap(); sleep(2)
        print("PROBE due after a day of the calendar: \(row.label)"); say("due-after-calendar")
        row.tap(); sleep(2)
        app.datePickers.firstMatch.buttons.firstMatch.tap(); sleep(1); say("due-wheel")
        app.pickerWheels.firstMatch.adjust(toPickerWheelValue: "March"); sleep(4); say("due-wheel-turned")
        let take = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Choose'")).firstMatch
        print("PROBE take: \(take.exists ? take.label : "none") alert=\(app.alerts.count)")
        if take.exists { take.tap(); sleep(3) }
        print("PROBE after take: alert=\(app.alerts.count)"); say("due-wheel-taken")
    }

    func test2Capture() {
        open("/capture")
        let chip = app.buttons["Reminder"].firstMatch
        guard chip.waitForExistence(timeout: 60) else { print("PROBE no reminder\n\(app.debugDescription)"); return }
        sleep(1); say("capture")
        chip.tap(); sleep(1); say("capture-reminder")
        app.buttons["In 1 hour"].firstMatch.tap(); sleep(1); say("capture-reminder-set")
        app.buttons["Task"].firstMatch.tap(); sleep(1); say("capture-task")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Due date'")).firstMatch.tap(); sleep(2); say("capture-due")
        app.buttons["Tomorrow"].firstMatch.tap(); sleep(2); say("capture-due-set")
        app.buttons["Close"].firstMatch.tap(); sleep(2); say("capture-closed")
    }

    func test3Account() {
        open("/account")
        let out = app.buttons["Sign out"]
        guard out.waitForExistence(timeout: 60) else { print("PROBE no account"); return }
        out.tap(); sleep(1); say("account-sign-out")
    }
}
