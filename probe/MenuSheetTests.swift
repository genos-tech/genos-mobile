import XCTest

final class MenuSheetTests: LaunchingTestCase {
    let app = XCUIApplication(bundleIdentifier: ProcessInfo.processInfo.environment["APP_ID"]!)
    let fixes = ["9", "0"]
    let session = ["-genosTestSession", "1", "-genosTestHuddle", "live"]

    override func setUp() { continueAfterFailure = true }

    func picture(_ name: String) {
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = name
        picture.lifetime = .keepAlways
        add(picture)
    }

    func element(_ label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    func start(_ args: [String]) {
        app.terminate()
        app.launchArguments = session + args
        launch(app)
    }

    func run(_ place: String, _ path: String, row: String, choice: String, dy: Double = 0.5,
             prepare: () -> Void = {}) {
        for fix in fixes {
            start(["-genosTestPath", path, "-genosMenuFix", fix])
            let tag = "\(place)-fix\(fix)"
            sleep(8)
            prepare()
            let button = app.buttons[row].firstMatch
            guard button.waitForExistence(timeout: 90) else {
                print("NOTE probe: \(tag): the row is not there")
                picture("\(tag)-0-failed")
                continue
            }
            sleep(2)
            picture("\(tag)-1-closed")
            let before = button.value as? String ?? "?"
            button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: dy)).tap()
            sleep(3)
            picture("\(tag)-2-open")
            guard element(choice).waitForExistence(timeout: 3) else {
                print("NOTE probe: \(tag): the choice \(choice) is not there")
                continue
            }
            element(choice).tap()
            sleep(3)
            picture("\(tag)-3-chosen")
            let after = button.exists ? (button.value as? String ?? "?") : "gone"
            print("NOTE probe: \(tag): '\(before)' -> '\(after)'")
        }
    }

    /// The first launch on a new simulator can stop at the sign-in screen.
    func testAAAWarmUp() {
        start(["-genosTestPath", "/account"])
        sleep(40)
    }

    func testStatus() { run("status", "/status", row: "Clear after", choice: "1 hour") }

    func testHuddleCamera() {
        run("camera", "/huddle-settings", row: "Camera at the start", choice: "Back", dy: 0.25)
    }

    func testHuddleBackground() {
        run("background", "/huddle-settings", row: "Background", choice: "Window") { app.swipeUp() }
    }

    func testAccount() { run("account", "/account", row: "Online status", choice: "Always offline") }

    func testHuddleStart() {
        run("start", "/huddle?chat=test-chat-1", row: "Background", choice: "Window") {
            app.buttons["Turn camera on"].firstMatch.tap()
            sleep(4)
        }
    }

    /// Menus that were right before: the same pictures with and without the change.
    func testControls() {
        for (place, path) in [("reminder", "/capture"), ("task-status", "/task/test-task-214"),
                              ("edit-picture", "/edit-profile")] {
            for fix in fixes {
                start(["-genosTestPath", path, "-genosMenuFix", fix, "-genosTestPress", place])
                sleep(15)
                picture("\(place)-fix\(fix)-2-open")
            }
        }
    }
}
