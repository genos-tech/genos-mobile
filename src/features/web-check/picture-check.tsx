/**
 * Test builds only: a bundled page that looks like a board is pictured as a real one is
 * (`modules/genos-picture`), and then its picture stands in its place, as it does while a page
 * loads. So the CI simulator job proves that the picture is taken and is the same size.
 */
import { useRef, useState } from "react";
import { type HostInstance, Settings, StyleSheet, View } from "react-native";

import { PagePictureView } from "@/features/web/page-picture";
import { shoot } from "@/platform/page-picture";
import { markCheck } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { WebPart } from "@/platform/web-part";
import { colors } from "@/theme";
import type { PagePicture } from "@shared/page-pictures";

const card = `<div class="card"><b>Launch page</b><i></i></div>`;
const column = `<div class="column">${card.repeat(5)}</div>`;
const html = `<!doctype html><meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><style>
:root { color-scheme: light dark; font: 16px -apple-system; }
body { display: flex; gap: 12px; margin: 0; padding: 70px 16px; overflow: hidden; }
.column { flex: 0 0 74%; border-top: 3px solid #7c3aed; padding-top: 12px; }
.card { border: 1px solid #8884; border-radius: 12px; padding: 14px; margin-bottom: 12px; }
i { display: block; width: 50%; height: 8px; margin-top: 14px; border-radius: 4px; background: #8886; }
</style>${column}${column}<script>window.ReactNativeWebView.postMessage('{"type":"ready"}')</script>`;

const NAME = "page-picture";

export function PictureCheck() {
    const asked =
        process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" && Settings.get("genosTestPress") === NAME;
    return asked ? <Check /> : null;
}

function Check() {
    const around = useRef<HostInstance>(null);
    const [ready, setReady] = useState(false);
    const [image, setImage] = useState<PagePicture | null>(null);
    const take = async () => {
        const start = Date.now();
        const shot = await shoot(
            around.current,
            `return document.querySelector("b").textContent;`
        );
        if (shot?.before !== "Launch page" || shot.after !== shot.before) return;
        const kb = Math.round(shot.png.length / 1000);
        markCheck("genosPicture", `${Date.now() - start} ms, ${kb} KB, ${shot.width} points wide`);
        setImage({ ...shot, look: "", title: "" });
    };
    useTestPress(NAME, ready ? take : null, () => image !== null);
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
            {image ? (
                <PagePictureView image={image} />
            ) : (
                <View ref={around} collapsable={false} style={{ flex: 1 }}>
                    <WebPart source={{ kind: "bundled", html }} onReady={() => setReady(true)} />
                </View>
            )}
        </View>
    );
}
