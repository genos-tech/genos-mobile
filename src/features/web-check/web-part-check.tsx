/**
 * Test builds only: a tiny bundled web part that asks for the token and says it is ready once it
 * has it, so the CI simulator job proves that messages travel both ways on iOS.
 */
import { View } from "react-native";

import { sawLayout } from "@/platform/diagnosis";
import { markCheck, omitted } from "@/platform/simulator-check";
import { WebPart } from "@/platform/web-part";

const html = `<!doctype html><meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'unsafe-inline'"><script>
window.addEventListener("genos-native", function () {
    window.ReactNativeWebView.postMessage('{"type":"ready"}');
});
window.ReactNativeWebView.postMessage('{"type":"need-token"}');
</script>`;

export function WebPartCheck() {
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1" || omitted("web")) return null;
    return (
        <View
            accessibilityElementsHidden
            onLayout={() => sawLayout("5-web-part")}
            style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
        >
            <WebPart
                source={{ kind: "bundled", html }}
                onReady={() => markCheck("genosWebPart", "ready")}
            />
        </View>
    );
}
