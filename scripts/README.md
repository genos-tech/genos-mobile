# Scripts

- `audit.mjs`: the dependency audit CI runs; accepted advisories are in `audit-allow.json`.
- `check-bundle.mjs`: proves that a bundle has none of the invented chats of the simulator check.
- `check-ios-project.mjs`: checks the Xcode project generated for a release.
- `check-picture.mjs`: tells an empty screenshot of the simulator from one that shows a screen.
- `simulator-check.sh`: macOS only; opens a simulator build and takes screenshots, and
  looks for an answer of a server in the files of the app.
- `test-transfer.sh`: tries the Swift code of `modules/genos-transfer` against two small servers.
