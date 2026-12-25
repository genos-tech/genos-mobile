/**
 * Test builds only: a tiny bundled web part that asks for the token and says it is ready once it
 * has it, so the CI simulator job proves that messages travel both ways on iOS. Its view is then
 * moved to another place, as the kept view is (`kept-view-keeper.tsx`), and asked again: only the
 * same page, still running, gives the second answer.
 */
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Portal, PortalHost } from "react-native-teleport";

import { markCheck } from "@/platform/simulator-check";
import { WebPart, type WebPartHandle } from "@/platform/web-part";

const html = `<!doctype html><meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'unsafe-inline'"><script>
var answers = 0;
window.addEventListener("genos-native", function () {
    answers += 1;
    window.ReactNativeWebView.postMessage(answers === 1 ? '{"type":"ready"}' : '{"type":"close"}');
});
window.ReactNativeWebView.postMessage('{"type":"need-token"}');
</script>`;

const PLACE = "web-check";

export function WebPartCheck() {
    const view = useRef<WebPartHandle>(null);
    const [moved, setMoved] = useState(false);
    useEffect(() => {
        if (moved) view.current?.tell({ type: "token-unavailable" });
    }, [moved]);
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1") return null;
    return (
        <View
            accessibilityElementsHidden
            style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
        >
            <PortalHost name={PLACE} style={StyleSheet.absoluteFill} />
            <Portal hostName={moved ? PLACE : undefined} style={StyleSheet.absoluteFill}>
                <WebPart
                    ref={view}
                    source={{ kind: "bundled", html }}
                    onReady={() => setMoved(true)}
                    onClose={() => markCheck("genosWebPart", "ready")}
                />
            </Portal>
        </View>
    );
}
