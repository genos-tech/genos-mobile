# Scripts

- `audit.mjs`: the dependency audit CI runs; accepted advisories are in `audit-allow.json`.
- `check-bundle.mjs`: proves that a bundle has none of the invented chats of the simulator check.
- `check-ios-project.mjs`: checks the Xcode project generated for a release.
- `emoji-japanese.mjs`: writes the Japanese words of the emoji search
  (`src/features/emoji/japanese.json`) from Unicode's annotations.
- `check-picture.mjs`: tells an empty screenshot of the simulator from one that shows a screen.
- `gather-pictures.mjs`: checks that the Macs that share the simulator check took every picture.
- `native-key.sh`: a key for what the compiled app depends on, so CI knows when to build it again.
- `simulator-bundle.sh`: makes the simulator app's JavaScript on Linux, as Xcode does.
- `simulator-check.sh`: macOS only; opens a simulator build and takes screenshots, and
  looks for an answer of a server in the files of the app. CI shares its list between Macs.
- `test-touch.sh`: macOS only; taps on names, and on the button of a team, in a simulator build
  as a finger does (`touch/`), shares a page of Safari and answers a notification. The app's own test presses do not prove that a touch gets there.
- `store-pictures.sh`: macOS only; takes the pictures of the App Store page from a simulator
  build of the check, in English and Japanese, at the store's two iPhone sizes.
- `test-share.sh`: tries the folder that the share extension and the app have together.
- `test-transfer.sh`: tries the Swift code of `modules/genos-transfer` against two small servers.
