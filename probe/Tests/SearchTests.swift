import XCTest

/// The search field used with real taps and a real keyboard.
final class SearchTests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)

    override func setUp() {
        continueAfterFailure = true
        XCUIDevice.shared.appearance = .light
    }

    func open(chat: Bool, _ more: [String] = []) {
        app.terminate()
        app.launchArguments = ["-genosTestSession", "1"] + (chat ? ["-genosTestPath", "/chat/test-chat-2"] : []) + more
        app.launch()
    }

    var field: XCUIElement { app.searchFields.firstMatch }

    func say(_ name: String, _ step: String) {
        let there = field.exists
        let value = there ? (field.value as? String ?? "") : ""
        let keyboard = app.keyboards.firstMatch.exists
        print("PROBE \(name) | \(step) | field=\(there) value=\(value) hittable=\(there && field.isHittable) keyboard=\(keyboard)")
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = "\(name)-\(step)"
        picture.lifetime = .keepAlways
        add(picture)
    }

    /// The magnifier, tapped as soon as it is there.
    @discardableResult func tapSearch(chat: Bool, _ name: String) -> Bool {
        let bar = app.navigationBars.firstMatch
        if chat {
            guard app.navigationBars.staticTexts["Kiosk launch"].waitForExistence(timeout: 40)
                || app.navigationBars.otherElements["Kiosk launch, 8 members"].waitForExistence(timeout: 5)
            else { print("PROBE \(name) | no chat\n\(app.debugDescription)"); return false }
        }
        let button = bar.buttons["Search"]
        guard button.waitForExistence(timeout: 40) else {
            print("PROBE \(name) | no magnifier\n\(app.debugDescription)")
            return false
        }
        button.tap()
        guard field.waitForExistence(timeout: 10) else {
            say(name, "no-field-after-tap")
            return false
        }
        return true
    }

    func type(_ words: String) {
        field.typeText(words)
        sleep(1)
    }

    /// Closes the field with its x, which shows the title under it.
    func close(_ name: String, _ expected: String) {
        app.buttons["Close"].firstMatch.tap()
        sleep(2)
        let bar = app.navigationBars.firstMatch
        let labels = (bar.staticTexts.allElementsBoundByIndex + bar.otherElements.allElementsBoundByIndex).map(\.label)
        let results = app.descendants(matching: .any)["search-results"].exists
        print("PROBE \(name) | closed | title-as-expected=\(labels.contains { $0.contains(expected) } || bar.identifier.contains(expected)) results=\(results) bar=\(bar.identifier) labels=\(labels)")
        say(name, "4-closed")
    }

    func test1TapAndType() {
        for run in 1...3 {
            open(chat: true)
            guard tapSearch(chat: true, "tap-\(run)") else { continue }
            type("hours")
            say("tap-\(run)", "typed")
            close("tap-\(run)", "Kiosk launch")
        }
    }

    func test2HeaderChanges() {
        for (how, expected) in [("title", "Kiosk launch 2027"), ("members", "12 members"), ("appear", "7 members"), ("vanish", "Kiosk launch"), ("all", "9 members")] {
            for keyboard in [true, false] {
                let name = how + (keyboard ? "" : "-dragged")
                open(chat: true, ["-genosTestHeaderChange", how])
                guard tapSearch(chat: true, name) else { continue }
                type("hours")
                if !keyboard { app.swipeUp() }
                sleep(6)
                say(name, "2-after-change")
                close(name, expected)
            }
        }
    }

    /// The field again after the first time, and after a result.
    func test3Again() {
        open(chat: true)
        guard tapSearch(chat: true, "again") else { return }
        type("hours")
        app.staticTexts["Clara Lind"].firstMatch.tap()
        sleep(4)
        app.navigationBars.buttons.firstMatch.tap()
        sleep(3)
        say("again", "1-back")
        field.tap()
        sleep(1)
        field.typeText(" text")
        sleep(2)
        say("again", "2-typed-more")
        close("again", "Kiosk launch")
        guard tapSearch(chat: true, "again") else { return }
        type("demo")
        say("again", "5-second-search")
    }
}
