/**
 * The one way to show a web part inside the app. It shows exact Genos addresses or a page that
 * ships with the app, nothing else, keeps no cookies or storage, and answers only the messages
 * in `shared/web-part.ts`.
 *
 * Written and checked for iOS. Before an Android release: Android's view can load an address
 * before this code has decided, does not say whether a link was tapped, names a bundled page's
 * origin differently and keeps DOM storage.
 */
import { useRef, useState } from "react";
import { Linking } from "react-native";
import { WebView } from "react-native-webview";

import { ErrorScreen } from "@/components/error-screen";
import { session } from "@/features/session/session";
import { colors } from "@/theme";
import {
    type FromWeb,
    isAllowedAddress,
    isInlineFrame,
    pageUrl,
    parseFromWeb,
    type ToWeb,
    type WebPartSource,
} from "@shared/web-part";

import { log } from "./log";

type Props = {
    source: WebPartSource;
    onReady?: () => void;
    onOpenLink?: (url: string) => void;
    onClose?: () => void;
};

export function WebPart({ source, onReady, onOpenLink, onClose }: Props) {
    const view = useRef<WebView<object>>(null);
    const [failed, setFailed] = useState<Error | null>(null);
    /** Goes up to build the view anew after the system ends its web process. */
    const [life, setLife] = useState(0);

    const tell = (message: ToWeb) => {
        const data = JSON.stringify(JSON.stringify(message));
        // Asked again at the moment of handing over: the page may have changed meanwhile.
        const here =
            source.kind === "page"
                ? `location.origin===${JSON.stringify(new URL(pageUrl("/")).origin)}`
                : `location.href==="about:blank"`;
        view.current?.injectJavaScript(
            `if(${here})window.dispatchEvent(new MessageEvent("genos-native",{data:${data}}));true;`
        );
    };

    const receive = async (message: FromWeb) => {
        switch (message.type) {
            case "ready":
                return onReady?.();
            case "need-token": {
                const accessToken = await session.accessToken();
                tell(accessToken ? { type: "token", accessToken } : { type: "token-unavailable" });
                return;
            }
            case "open-link":
                return onOpenLink?.(message.url);
            case "close":
                return onClose?.();
        }
    };

    if (failed) return <ErrorScreen error={failed} retry={() => setFailed(null)} />;
    const fail = () => setFailed(new Error("web part did not load"));

    // The type argument works around the library's default, which leaves no valid props.
    return (
        <WebView<object>
            ref={view}
            source={source.kind === "page" ? { uri: pageUrl(source.path) } : { html: source.html }}
            // Every address is decided below. A narrower list would make the library hand the
            // others to the system by itself.
            originWhitelist={["*"]}
            key={life}
            onShouldStartLoadWithRequest={({ url, navigationType, isTopFrame }) => {
                if (isAllowedAddress(url, source)) return true;
                // A frame inside an allowed page. It cannot send messages or get the token.
                if (isTopFrame === false && isInlineFrame(url)) return true;
                // A link the person tapped opens outside; anything else is dropped.
                if (navigationType === "click" && /^(https?|mailto):/.test(url)) {
                    void Linking.openURL(url);
                } else {
                    log.warn("web_part.blocked", {});
                }
                return false;
            }}
            onMessage={({ nativeEvent }) => {
                // The address of the frame that sent it.
                if (!isAllowedAddress(nativeEvent.url, source)) return;
                const message = parseFromWeb(nativeEvent.data);
                if (message) void receive(message);
            }}
            onError={fail}
            onHttpError={fail}
            // A reload would not bring a bundled page back.
            onContentProcessDidTerminate={() => setLife((n) => n + 1)}
            onRenderProcessGone={() => setLife((n) => n + 1)}
            incognito
            allowFileAccess={false}
            allowsLinkPreview={false}
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            webviewDebuggingEnabled={__DEV__}
            style={{ backgroundColor: colors.background }}
        />
    );
}
