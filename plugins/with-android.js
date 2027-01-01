const { withGradleProperties } = require("expo/config-plugins");

// The template's limits end the release build while it shrinks the code ("out of JVM Metaspace").
const MEMORY = "-Xmx4096m -XX:MaxMetaspaceSize=1024m";

/** What the generated Android project needs and the app config has no field for. */
module.exports = (config) =>
    withGradleProperties(config, (built) => {
        const line = built.modResults.find(
            (one) => one.type === "property" && one.key === "org.gradle.jvmargs"
        );
        if (line) line.value = MEMORY;
        else built.modResults.push({ type: "property", key: "org.gradle.jvmargs", value: MEMORY });
        return built;
    });
