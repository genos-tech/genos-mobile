/**
 * Test builds only: a tiny bundled web part that asks for the token and says it is ready once it
 * has it, so the CI simulator job proves that messages travel both ways on iOS. Its view is then
 * moved to another place, as the kept view is (`kept-view-keeper.tsx`), and asked again: only the
 * same page, still running, gives the second answer.
 */
import { useEffect, useRef, useState } from "react";
import { Settings, StyleSheet, View } from "react-native";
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

// Probe only: a page with sizes in px and rem, and what the app says was chosen on it.
const sample = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<body style="font-family:-apple-system;margin:16px;margin-top:70px;background:#fff;color:#111">
<div style="font-size:22px;font-weight:700">Note title · ノート</div>
<p style="font-size:14px">Body of 14px: the kiosk opens at nine. 券売機は九時に開きます。</p>
<p style="font-size:1rem">Body of 1rem: bring the new signs.</p>
<button style="font-size:14px;height:32px">Button 14px</button>
<input style="font-size:16px;width:90%;margin-top:12px" value="Input 16px">
<pre id="c" style="font-size:12px;white-space:pre-wrap"></pre>
<script>
window.ReactNativeWebView.postMessage('{"type":"ready"}');
window.ReactNativeWebView.postMessage(JSON.stringify(
    {type: "view-choice", key: "taskFilters:board:7", value: "kept-by-the-app"}));
setTimeout(function () {
    document.getElementById("c").textContent =
        "chosen: " + JSON.stringify(window.genosViewChoices) +
        " · text size: " + document.documentElement.style.webkitTextSizeAdjust;
}, 1500);
</script>`;

export function WebPartCheck() {
    const view = useRef<WebPartHandle>(null);
    const [moved, setMoved] = useState(false);
    useEffect(() => {
        if (moved) view.current?.tell({ type: "token-unavailable" });
    }, [moved]);
    if (process.env.EXPO_PUBLIC_SIMULATOR_CHECK !== "1") return null;
    const press = String(Settings.get("genosTestPress") ?? "");
    return (
        <>
            {press.startsWith("probe-web") ? (
                <View style={StyleSheet.absoluteFill}>
                    <WebPart
                        source={{ kind: "bundled", html: sample }}
                        shownPath={
                            press === "probe-web-board"
                                ? "/app/workspace/tasks/project/1"
                                : "/app/workspace/notes/my/1"
                        }
                    />
                </View>
            ) : null}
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
        </>
    );
}
