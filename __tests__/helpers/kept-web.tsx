/**
 * Stands for the web view and the web app in it, as far as the app can tell: it keeps the address
 * it was started at and then sent to, says that it can be sent on, and numbers what it says, as
 * `KeptPage` of the web app does. Every view that was ever built is kept here to look at.
 */
import { act } from "@testing-library/react-native";
import { useEffect, useImperativeHandle, useLayoutEffect, useState } from "react";

export interface FakeView {
    props: Record<string, any>;
    /** Where it was started, then each page it was sent to. */
    addresses: string[];
    /** Everything else it was told. */
    told: { type: string; id?: string }[];
    gone: boolean;
}

export const web = {
    views: [] as FakeView[],
    /** A web app from before it could be sent from page to page. */
    old: false,
    /** A page that does not load, so it says nothing. */
    silent: false,
    reset() {
        web.views = [];
        web.old = false;
        web.silent = false;
    },
    /** The view that is there now. */
    view: () => web.views.filter((view) => !view.gone).at(-1),
    /** The page it is on, without the number of the visit. */
    page: () =>
        web
            .view()
            ?.addresses.at(-1)
            ?.replace(/[?&]kept=\d+$/, ""),
    visit: () => visitOf(web.view()),
};

const visitOf = (view: FakeView | undefined): number | undefined => {
    const found = /[?&]kept=(\d+)$/.exec(view?.addresses.at(-1) ?? "");
    return found && !web.old ? Number(found[1]) : undefined;
};

const ON_THE_SITE = "https://genosai.dev/workspace/x";

/** The view starts on the page that takes the stored code and goes straight on: here at once. */
const goneOn = (uri: string) => {
    const address = new URL(uri);
    const next = address.searchParams.get("next");
    return address.pathname === "/app/code-boot.html" && next ? `${address.origin}${next}` : uri;
};

const message = (view: FakeView, words: object, url = ON_THE_SITE) =>
    view.props.onMessage({ nativeEvent: { data: JSON.stringify(words), url } });

/** The page says something, about the page it is on now unless a number is given. */
export const say = (words: object, url?: string) =>
    act(async () => {
        const view = web.view()!;
        const visit = visitOf(view);
        message(view, visit === undefined ? words : { visit, ...words }, url);
    });

function WebView({ ref, ...props }: Record<string, any>) {
    const [id] = useState(
        () =>
            web.views.push({
                props,
                addresses: [props.source.uri ? goneOn(props.source.uri) : "about:blank"],
                told: [],
                gone: false,
            }) - 1
    );
    // The handlers of the last render are the ones the real view would call.
    useLayoutEffect(() => {
        web.views[id]!.props = props;
    });
    useImperativeHandle(ref, () => ({
        injectJavaScript: (code: string) => {
            const data = /\{data:("(?:[^"\\]|\\.)*")\}/.exec(code);
            const told = data && JSON.parse(JSON.parse(data[1]!));
            if (told?.type === "open") {
                web.views[id]!.addresses.push(`https://genosai.dev${told.path}`);
            } else if (told) web.views[id]!.told.push(told);
        },
    }));
    useEffect(() => {
        const view = web.views[id]!;
        view.gone = false;
        const visit = visitOf(view);
        if (visit !== undefined && !web.silent) {
            message(view, { type: "ready", listening: true, visit });
        }
        return () => {
            view.gone = true;
        };
    }, [id]);
    return null;
}

export const webViewMock = { WebView };
