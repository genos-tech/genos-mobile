/** Probe only, never merged: a real web screen view on the live start page. */
import { useRef } from "react";
import { Settings, View } from "react-native";

import { bootPath } from "@shared/web-code";

import { WebPart, type WebPartHandle } from "./web-part";

let said = "";
const mark = (word: string) => {
    said = `${said} ${word}`;
    Settings.set({ genosProbeSaid: said });
};

export function ProbeBoot() {
    const view = useRef<WebPartHandle>(null);
    if (String(Settings.get("genosProbeBoot")) !== "1") return null;
    return (
        <View style={{ height: 40 }}>
            <WebPart
                ref={view}
                source={{ kind: "page", path: bootPath("/app/idle") }}
                accept={(message) => {
                    mark(message.type);
                    if (message.type === "code-wanted") view.current?.tell({ type: "code-done" });
                    return false;
                }}
                onLost={(how) => mark(`lost-${how}`)}
            />
        </View>
    );
}
