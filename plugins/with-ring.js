/**
 * What a call on iOS's own call screen needs (`modules/genos-push/ios/RingHost.swift`): the right to
 * be started for one, and a way to start the JavaScript while there is no screen, on a locked phone.
 * `app.config.ts` adds this only to a build that can be signed for push.
 */
const { withAppDelegate, withInfoPlist } = require("expo/config-plugins");

const FACTORY = "  var reactNativeFactory: RCTReactNativeFactory?\n";
/** The first screen finds it started and takes it: React Native makes it once. */
const START = `
  /// Starts the JavaScript without a screen (\`plugins/with-ring.js\`).
  @objc func genosStartWithoutScreen() {
    guard let factory = reactNativeFactory else { return }
    factory.rootViewFactory.initializeReactHost(
      launchOptions: nil,
      bundleConfiguration: factory.bundleConfiguration,
      devMenuConfiguration: factory.devMenuConfiguration ?? RCTDevMenuConfiguration.default()
    )
  }
`;

const withStart = (config) =>
    withAppDelegate(config, (mod) => {
        const { contents } = mod.modResults;
        if (contents.includes("genosStartWithoutScreen")) return mod;
        if (contents.split(FACTORY).length !== 2) {
            throw new Error("with-ring: the app delegate is not the one that is known here.");
        }
        mod.modResults.contents = contents.replace(FACTORY, () => FACTORY + START);
        return mod;
    });

module.exports = (config) =>
    withInfoPlist(withStart(config), (mod) => {
        const modes = new Set(mod.modResults.UIBackgroundModes ?? []);
        mod.modResults.UIBackgroundModes = [...modes.add("voip")];
        return mod;
    });
