/**
 * The one way to show a web part inside the app. It shows exact Genos addresses or a page that
 * ships with the app, nothing else, keeps no cookies or storage, and answers only the messages
 * in `shared/web-part.ts`.
 *
 * Written and checked for iOS. Before an Android release: Android's view can load an address
 * before this code has decided, does not say whether a link was tapped, names a bundled page's
 * origin differently and keeps DOM storage.
 */
import {
    type ReactNode,
    type Ref,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { Linking, StyleSheet, useWindowDimensions, View } from "react-native";
import { WebView } from "react-native-webview";

import { ErrorScreen } from "@/components/error-screen";
import { useDataState } from "@/features/data/data";
import { checkAccount } from "@/features/session/check-account";
import { session } from "@/features/session/session";
import { colors } from "@/theme";
import {
    type Bar,
    type FromWeb,
    isAllowedAddress,
    isBootPage,
    isInlineFrame,
    isNoteFrame,
    pageUrl,
    parseFromWeb,
    type ToWeb,
    type WebPartSource,
    WORKSPACE_PATH,
} from "@shared/web-part";
import type { ToKeptWeb } from "@shared/kept-web";
import type { Choices } from "@shared/view-choices";
import { textSizeFor } from "@shared/web-address";
import { BOOT_PATH, type ToBootWeb } from "@shared/web-code";

import { log } from "./log";
import { servers } from "./servers";
import { useScreenTimes } from "./screen-times";

const never = () => () => {};
const NOTHING_CHOSEN: Choices = {};

/** The page itself waits 20 seconds for a token before it says that it could not open. */
const LONGEST_WAIT_MS = 30_000;

type Props = {
    source: WebPartSource;
    /** Lies over the part until it says that it is ready. */
    cover?: ReactNode;
    onReady?: () => void;
    onOpenLink?: (url: string) => void;
    onClose?: () => void;
    /** What the page asks the app's top bar to hold, and the way to say which was tapped. Null
     *  when there is no page to hold one. */
    onBar?: (bar: Bar | null, press: (id: string) => void) => void;
    onCopyLink?: (url: string) => void;
    // The rest is for the view that the app keeps and sends from page to page (`kept-view.ts`).
    ref?: Ref<WebPartHandle>;
    /** Asked about each message of an allowed page before it is acted on; false drops it. */
    accept?: (message: FromWeb, data: string) => boolean;
    /** The page did not load, or its process ended: the owner builds the view anew. */
    onLost?: (how: "failed" | "ended") => void;
    /** The page a kept view shows now, which is not the address it was opened with. */
    shownPath?: string;
};

export type WebPartHandle = { tell: (message: ToWeb | ToKeptWeb | ToBootWeb) => void };

export function WebPart({
    source,
    cover,
    onReady,
    onOpenLink,
    onClose,
    ref,
    accept,
    onLost,
    onBar,
    onCopyLink,
    shownPath,
}: Props) {
    const view = useRef<WebView<object>>(null);
    const { fontScale } = useWindowDimensions();
    const state = useDataState();
    const choices = state.status === "ready" ? state.data.viewChoices : undefined;
    const chosen = useSyncExternalStore(
        choices?.subscribe ?? never,
        () => choices?.get() ?? NOTHING_CHOSEN
    );
    const [failed, setFailed] = useState<Error | null>(null);
    /** Goes up to build the view anew after the system ends its web process. */
    const [life, setLife] = useState(0);
    const [covered, setCovered] = useState(true);
    const waiting = covered && !failed && cover !== undefined;
    // A kept view is sent to many screens: `kept-view-keeper.tsx` times them.
    const timed = useScreenTimes(source.kind === "page" && !accept ? source.path : null, life);
    const fail = () => {
        setCovered(true);
        setFailed(new Error("web part did not load"));
    };
    // The bar's buttons belonged to the page that is gone.
    useEffect(() => {
        if (failed) onBar?.(null, () => {});
    }, [failed, onBar]);
    // A page whose code did not arrive says nothing.
    useEffect(() => {
        if (!waiting) return;
        const timer = setTimeout(fail, LONGEST_WAIT_MS);
        return () => clearTimeout(timer);
    }, [waiting, life]);

    const tell = (message: ToWeb | ToKeptWeb | ToBootWeb) => {
        const data = JSON.stringify(JSON.stringify(message));
        // Asked again at the moment of handing over: the page may have changed meanwhile.
        // The code goes to the start page alone, everything else to a page of the workspace.
        const at =
            message.type === "code" || message.type === "code-done"
                ? `location.pathname===${JSON.stringify(BOOT_PATH)}`
                : `${WORKSPACE_PATH}.test(location.pathname)`;
        const here =
            source.kind === "page"
                ? `location.origin===${JSON.stringify(new URL(pageUrl("/")).origin)}&&${at}`
                : `location.href==="about:blank"`;
        view.current?.injectJavaScript(
            `if(${here})window.dispatchEvent(new MessageEvent("genos-native",{data:${data}}));true;`
        );
    };

    useImperativeHandle(ref, () => ({ tell }));

    // What a page is told before it draws, and again when it changes. It draws its text as large
    // as the iPhone's text size asks (iOS only: WebKit's own setting, which grows text and nothing
    // else), and finds what was chosen on it before.
    const textSize = textSizeFor(
        shownPath ?? (source.kind === "page" ? source.path : ""),
        fontScale
    );
    // WebKit gives a changed size only to what is drawn after it: a note that was open stayed
    // small, and the next page kept the note's size. A rule for every element, written anew,
    // sizes what is on the page already.
    const setUp =
        `document.documentElement.style.webkitTextSizeAdjust="${textSize}%";` +
        `(function(s){s=document.getElementById("genos-text-size")||` +
        `document.documentElement.appendChild(Object.assign(document.createElement("style"),` +
        `{id:"genos-text-size"}));` +
        `s.textContent=":root,:root *{-webkit-text-size-adjust:${textSize}% !important}"})();` +
        // Past the largest size but two, the web app puts a control below its words.
        `document.documentElement.toggleAttribute("data-large-text",${textSize >= 120});` +
        `window.genosViewChoices=${JSON.stringify(chosen)};true;`;
    // The script a view starts with stays as it is while the view lives: to change it, the library
    // takes the page's message channel down and puts it up again, and what the page says in that
    // moment is lost. What changes later is run in the page.
    const build = failed ? -1 : life;
    const [start, setStart] = useState({ build, script: setUp });
    if (start.build !== build) setStart({ build, script: setUp });
    // The size or a choice changed, or the kept view went on to another kind of page.
    const told = useRef(setUp);
    useEffect(() => {
        if (told.current === setUp) return;
        told.current = setUp;
        view.current?.injectJavaScript(setUp);
    }, [setUp]);

    const receive = async (message: FromWeb) => {
        switch (message.type) {
            case "ready":
                timed("web_screen.ready");
                setCovered(false);
                return onReady?.();
            case "need-token": {
                const accessToken = await session.accessToken({ lasting: true });
                tell(accessToken ? { type: "token", accessToken } : { type: "token-unavailable" });
                timed("web_screen.token_sent");
                return;
            }
            case "drawn":
                return timed("web_screen.drawn");
            case "open-link":
                return onOpenLink?.(message.url);
            case "bar":
                return onBar?.(message.bar, (id) => tell({ type: "bar-action", id }));
            case "copy-link":
                return onCopyLink?.(message.url);
            case "view-choice":
                return choices?.keep(message.key, message.value);
            case "close":
                return onClose?.();
            // Said by a view that the app keeps: its keeper answers.
            case "copy-wanted":
            case "copy-shown":
            case "load-failed":
            case "edited":
                return;
            case "account-changed":
                onClose?.();
                return checkAccount();
        }
    };

    if (failed) return <ErrorScreen error={failed} retry={() => setFailed(null)} />;
    const rebuild = () => {
        onBar?.(null, () => {});
        setCovered(true);
        setLife((n) => n + 1);
    };

    // The type argument works around the library's default, which leaves no valid props.
    const part = (
        <WebView<object>
            ref={view}
            source={source.kind === "page" ? { uri: pageUrl(source.path) } : { html: source.html }}
            injectedJavaScriptBeforeContentLoaded={start.script}
            // A change made while the page was loading did not reach it.
            onLoadEnd={() => view.current?.injectJavaScript(setUp)}
            // Every address is decided below. A narrower list would make the library hand the
            // others to the system by itself.
            originWhitelist={["*"]}
            key={life}
            onShouldStartLoadWithRequest={({ url, navigationType, isTopFrame }) => {
                if (isAllowedAddress(url, source)) return true;
                // A frame inside an allowed page. It cannot send messages or get the token.
                if (
                    isTopFrame === false &&
                    (isInlineFrame(url) || isNoteFrame(url, servers.api))
                ) {
                    return true;
                }
                // A link the person tapped in the page opens outside, or hands a key to an
                // authenticator app; anything else is dropped. A frame says "click" for its own
                // scripts too, so nothing opens for one.
                const tapped = navigationType === "click" && isTopFrame !== false;
                if (tapped && /^(https?:|mailto:|otpauth:\/\/)/.test(url)) {
                    // Nothing on the phone may be there to open it.
                    Linking.openURL(url).catch(() => log.warn("link.open_failed", {}));
                } else {
                    log.warn("web_part.blocked", {});
                }
                return false;
            }}
            onMessage={({ nativeEvent }) => {
                // The address of the frame that sent it.
                if (!isAllowedAddress(nativeEvent.url, source)) return;
                const message = parseFromWeb(nativeEvent.data);
                if (message?.type === "code-wanted" && !isBootPage(nativeEvent.url)) return;
                if (message && (accept?.(message, nativeEvent.data) ?? true))
                    void receive(message);
            }}
            onError={onLost ? () => onLost("failed") : fail}
            onHttpError={onLost ? () => onLost("failed") : fail}
            // A reload would not bring a bundled page back.
            onContentProcessDidTerminate={onLost ? () => onLost("ended") : rebuild}
            onRenderProcessGone={onLost ? () => onLost("ended") : rebuild}
            incognito
            // Only genosai.dev and pages of the app's own (`WKAppBoundDomains` in app.config.ts).
            // It is also what lets the web app's worker run, which serves the kept code.
            limitsNavigationsToAppBoundDomains
            allowFileAccess={false}
            allowsLinkPreview={false}
            javaScriptCanOpenWindowsAutomatically={false}
            setSupportMultipleWindows={false}
            webviewDebuggingEnabled={__DEV__}
            style={{ backgroundColor: colors.background }}
        />
    );
    if (!cover) return part;
    return (
        <View style={{ flex: 1 }}>
            {part}
            {covered ? <View style={StyleSheet.absoluteFill}>{cover}</View> : null}
        </View>
    );
}
