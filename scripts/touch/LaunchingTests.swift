import XCTest

/// The base of the tap tests. On a busy Mac the app can fail to open in time, or the one of the
/// test before can fail to close, which says nothing about a tap: such a launch is tried once more,
/// and the log says so. Everything else that is recorded as a failure stays one, also during a
/// launch.
class LaunchingTestCase: XCTestCase {
    private var launching = false
    private var runnersFault: String?
    private let faultsOfTheRunner = [
        "Timed out attempting to launch app", "Failed to terminate",
    ]

    override func record(_ issue: XCTIssue) {
        if launching,
            let fault = faultsOfTheRunner.first(where: { issue.compactDescription.contains($0) })
        {
            runnersFault = fault
            return
        }
        let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        picture.name = "failed"
        picture.lifetime = .keepAlways
        add(picture)
        super.record(issue)
    }

    func launch(_ app: XCUIApplication) {
        runnersFault = nil
        launching = true
        app.launch()
        launching = false
        if let fault = runnersFault {
            // `test-touch.sh` shows the lines that start like this.
            print("NOTE touch: \(name): \(fault), launching it once more.")
            sleep(5)
            app.launch()
        }
    }
}
