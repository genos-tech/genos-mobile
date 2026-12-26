/**
 * The human check at password sign-in, in a small web view of its own: it shows one page and the
 * check's frames inside it, keeps nothing, and is given nothing.
 */
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Linking, Settings, useColorScheme, useWindowDimensions, View } from "react-native";
import { WebView } from "react-native-webview";

import { spacing } from "@/theme";
import {
    HUMAN_CHECK_URL,
    humanCheckPage,
    isHumanCheckAddress,
    parseHumanCheck,
    readSiteKey,
} from "@shared/human-check";

import { markCheck } from "./simulator-check";

/** With no key in the build there is no check, and the server decides. */
export const humanCheckKey = readSiteKey(
    process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ||
        // The simulator job turns the check on for one picture.
        (process.env.EXPO_PUBLIC_SIMULATOR_CHECK === "1" ? Settings.get("genosHumanCheck") : null)
);

export interface HumanCheckHandle {
    /**
     * The token for this try, after a short wait for a check that is still running. A token works
     * once, so the check starts again. Undefined when there is none: the server decides then.
     */
    take(): Promise<string | undefined>;
}

const WAIT_MS = 8_000;
/** The provider's sizes, in points. */
const WIDE = { minWidth: 300, height: 65 };
const COMPACT_HEIGHT = 140;

export function HumanCheck({
    siteKey,
    language,
    ref,
}: {
    siteKey: string;
    language: string;
    ref: Ref<HumanCheckHandle>;
}) {
    const view = useRef<WebView<object>>(null);
    const probeTokens = useRef(0);
    const token = useRef<string | undefined>(undefined);
    const failed = useRef(false);
    const waiting = useRef<(() => void) | null>(null);
    /** Goes up to build the view anew after the system ends its web process. */
    const [life, setLife] = useState(0);
    const dark = useColorScheme() === "dark";
    const compact = useWindowDimensions().width - 2 * spacing.md < WIDE.minWidth;
    const html = humanCheckPage(siteKey, { dark, compact, language });

    // A new page starts a new check, so what the last one gave is not used.
    useEffect(() => {
        token.current = undefined;
        failed.current = false;
    }, [html, life]);

    const settle = (value: string | undefined, isFailure: boolean) => {
        token.current = value;
        failed.current = isFailure;
        if (value || isFailure) waiting.current?.();
    };

    useImperativeHandle(ref, () => ({
        async take() {
            if (!token.current && !failed.current) {
                await new Promise<void>((resolve) => {
                    waiting.current = resolve;
                    setTimeout(resolve, WAIT_MS);
                });
                waiting.current = null;
            }
            const taken = token.current;
            if (taken || failed.current) {
                token.current = undefined;
                // After a failure the page may never have loaded: start it from the beginning.
                if (failed.current) setLife((n) => n + 1);
                else view.current?.injectJavaScript("window.genosCheckAgain();true;");
            }
            return taken;
        },
    }));

    return (
        <View style={{ height: compact ? COMPACT_HEIGHT : WIDE.height }}>
            <WebView<object>
                key={life}
                ref={view}
                testID="human-check"
                source={{ html, baseUrl: HUMAN_CHECK_URL }}
                originWhitelist={["*"]}
                onShouldStartLoadWithRequest={({ url, navigationType, isTopFrame }) => {
                    if (isHumanCheckAddress(url, isTopFrame !== false)) return true;
                    // The provider's own links, such as its privacy page.
                    if (navigationType === "click" && url.startsWith("https://")) {
                        void Linking.openURL(url);
                    }
                    return false;
                }}
                onMessage={({ nativeEvent }) => {
                    if (!isHumanCheckAddress(nativeEvent.url, true)) return;
                    const message = parseHumanCheck(nativeEvent.data);
                    if (!message) return;
                    // Probe only: what was heard, and a second token asked for by injection.
                    if (message.type === "token") {
                        probeTokens.current += 1;
                        const nth = probeTokens.current;
                        markCheck("genosHumanCheckResult", nth === 1 ? "passed" : "passed-twice");
                        if (nth === 1)
                            view.current?.injectJavaScript("window.genosCheckAgain();true;");
                    } else if (message.type === "failed") {
                        markCheck("genosHumanCheckResult", "failed");
                    }
                    settle(
                        message.type === "token" ? message.token : undefined,
                        message.type === "failed"
                    );
                }}
                onError={() => settle(undefined, true)}
                onContentProcessDidTerminate={() => setLife((n) => n + 1)}
                onRenderProcessGone={() => setLife((n) => n + 1)}
                incognito
                limitsNavigationsToAppBoundDomains={
                    String(Settings.get("genosProbeBound")) === "1"
                }
                allowFileAccess={false}
                allowsLinkPreview={false}
                javaScriptCanOpenWindowsAutomatically={false}
                setSupportMultipleWindows={false}
                scrollEnabled={false}
                webviewDebuggingEnabled={__DEV__}
                style={{ backgroundColor: "transparent" }}
            />
        </View>
    );
}
