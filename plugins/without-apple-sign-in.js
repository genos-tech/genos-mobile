/**
 * Takes the Sign in with Apple entitlement out of a build that cannot be signed for it (a free
 * personal team). `expo-apple-authentication` adds it to every build. Listed before that plugin,
 * so that this runs after it.
 */
const { withEntitlementsPlist } = require("expo/config-plugins");

module.exports = (config) =>
    withEntitlementsPlist(config, (entitlements) => {
        delete entitlements.modResults["com.apple.developer.applesignin"];
        return entitlements;
    });
