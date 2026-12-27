import XCTest

/// The base of the tap tests. On a busy Mac the app can fail to open in time, which says nothing
/// about a tap: such a launch is tried once more, and the log says so. Everything else that is
/// recorded as a failure stays one, also during a launch.
class LaunchingTestCase: XCTestCase {
    private var launching = false
    private var timedOut = false

    override func record(_ issue: XCTIssue) {
        if launching, issue.compactDescription.contains("Timed out attempting to launch app") {
            timedOut = true
            return
        }
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = "failed"
        picture.lifetime = .keepAlways
        add(picture)
        super.record(issue)
    }

    func launch(_ app: XCUIApplication) {
        timedOut = false
        launching = true
        app.launch()
        launching = false
        if timedOut {
            // `test-touch.sh` shows the lines that start like this.
            print("NOTE touch: \(name): the app did not open in time, launching it once more.")
            app.launch()
        }
    }
}
