const { createRunOncePlugin } = require("expo/config-plugins");
const {
    withNotificationsAndroid,
} = require("expo-notifications/plugin/build/withNotificationsAndroid");
const { withNotificationsIOS } = require("expo-notifications/plugin/build/withNotificationsIOS");

/**
 * `expo-notifications` with the sounds in the iPhone app only. Android refuses their names (a
 * "-" is not allowed there), and gets no notifications yet. It keeps the package's name, so the
 * package's own plugin is not applied a second time.
 */
module.exports = createRunOncePlugin(
    (config, props) =>
        withNotificationsIOS(withNotificationsAndroid(config, { ...props, sounds: [] }), props),
    "expo-notifications"
);
