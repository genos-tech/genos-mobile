/**
 * Owns the one web view the app keeps (MIP-3847) and moves it, as a native view, into the place
 * that the screen in front holds for it (`kept-web-part.tsx`). The web app in it starts once and is
 * then sent from page to page, so only the first opening loads its code.
 *
 * It stands at the root of the app, only while somebody is signed in, and is taken down with the
 * sign-in: a new person, team or language gets a new view. Between screens it waits, unseen, on a
 * page with nothing of anybody on it.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AppState, type HostInstance, StyleSheet, View } from "react-native";
import { Portal } from "react-native-teleport";

import { useSessionState } from "@/features/session/session";
import { useLanguage } from "@/i18n";
import { log } from "@/platform/log";
import { takePagePicture, type Taken } from "@/platform/page-picture";
import { kindOf } from "@/platform/screen-times";
import { keepCode, storedCode } from "@/platform/web-code";
import { WebPart, type WebPartHandle } from "@/platform/web-part";
import { idlePath, keptPath, readKeptWords } from "@shared/kept-web";
import type { Reader } from "@shared/web-address";
import { bootPath, inMessages } from "@shared/web-code";
import type { Bar, FromWeb } from "@shared/web-part";

import { keptView, useKeptView } from "./kept-view";
import { useViewOwner } from "./view-owner";

/** Once the first screen is up: a note tapped before the view is ready waits for all of it. */
export const WARM_AFTER_MS = 300;
/** As a view of its own waits (`web-part.tsx`). */
export const LONGEST_PAGE_MS = 30_000;
/**
 * When a page that is drawn is pictured, until it is found standing as it opened: what comes last,
 * such as faces, is then there.
 */
export const PICTURE_AFTER_MS = [500, 1_500, 4_000];
/** The view is not sent to its waiting page before the last picture is taken, but no longer. */
export const LONGEST_PICTURING_MS = 500;
/** Test builds reach no server, so there is nothing to get ready. */
const WARMS = process.env.EXPO_PUBLIC_TEST_SESSION !== "1";

export function KeptViewKeeper() {
    const owner = useViewOwner();
    const session = useSessionState();
    const language = useLanguage();
    const view = useKeptView();
    const teamId = session.status === "signed-in" ? session.account.teamId : null;
    const opened = useRef({ visit: -1, at: 0 });
    /** The page that takes the code did not load (an older web app has none): views go without. */
    const [plain, setPlain] = useState(false);

    useLayoutEffect(() => {
        if (owner) keptView.own(owner);
    }, [owner]);
    useEffect(() => () => keptView.reset(), []);
    useEffect(() => {
        if (!owner || !WARMS) return;
        const timer = setTimeout(keptView.warm, WARM_AFTER_MS);
        return () => clearTimeout(timer);
    }, [owner]);

    // A page whose code did not arrive says nothing. Counted only while its screen is in front.
    const waitingInFront = view.shown !== null && !view.ready && view.front === view.shown.key;
    useEffect(() => {
        if (!waitingInFront) return;
        const timer = setTimeout(() => keptView.lost("failed", view.life), LONGEST_PAGE_MS);
        return () => clearTimeout(timer);
    }, [waitingInFront, view.visit, view.life]);

    // For the phone's console, as `screen-times.ts` writes for a view of its own.
    useEffect(() => {
        const { shown, visit, warm } = keptView.state();
        if (!shown) return;
        opened.current = { visit, at: Date.now() };
        log.timing("web_screen.opened", { view: kindOf(shown.path), warm });
    }, [view.visit]);
    const timed = useCallback((event: string) => {
        const { shown, visit } = keptView.state();
        if (!shown || visit !== opened.current.visit) return;
        log.timing(event, { view: kindOf(shown.path), ms: Date.now() - opened.current.at });
    }, []);

    if (!owner || !teamId || view.owner !== owner || !view.alive || view.unsupported) return null;
    return (
        <View
            style={styles.waiting}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
        >
            <Page
                key={`${owner}:${view.life}`}
                reader={{ teamId, language }}
                timed={timed}
                plain={plain}
                onNoBootPage={() => setPlain(true)}
            />
        </View>
    );
}

/** Gives the page before the web app what the phone has of the web app's code. */
async function handCode(
    handle: RefObject<WebPartHandle | null>,
    timed: (event: string) => void
): Promise<void> {
    for (const files of inMessages(await storedCode())) {
        handle.current?.tell({ type: "code", files });
    }
    handle.current?.tell({ type: "code-done" });
    timed("web_screen.code_handed");
}

/** Answers a note page that asks for the phone's copy, if it is still the page that asked. */
async function giveCopy(
    handle: RefObject<WebPartHandle | null>,
    key: string,
    visit: number
): Promise<void> {
    // A database that has closed (a sign-out) has nothing to give.
    const copy = await keptView
        .handlers(key)
        ?.stored?.()
        .catch(() => null);
    if (copy && keptView.state().visit === visit) {
        handle.current?.tell({ type: "copy", visit, ...copy });
    }
}

/**
 * Pictures the page of a screen that keeps one: once it is drawn, and as the person leaves it or
 * the app. Gives how to ask, once, for the one under way.
 */
function usePagePictures(around: RefObject<HostInstance | null>) {
    const { front, shown, visit, drawn } = useKeptView();
    const under = useRef<Promise<unknown> | null>(null);
    /** How the page of a visit stood when it was pictured first. */
    const first = useRef<(Omit<Taken, "png"> & { visit: number }) | null>(null);
    const key = shown !== null && front === shown.key && drawn ? shown.key : null;

    useEffect(() => {
        const picture = key === null ? undefined : keptView.handlers(key)?.picture;
        if (!picture) return;
        const take = async () => {
            const before = first.current?.visit === visit ? first.current : null;
            const title = picture.title();
            const taken = await takePagePicture(around.current, visit, before?.stands ?? null);
            if (!taken) return false;
            // The view has moved on to where it waits, which is larger.
            if (before && (before.width !== taken.width || before.height !== taken.height)) {
                return false;
            }
            first.current = {
                visit,
                stands: taken.stands,
                width: taken.width,
                height: taken.height,
            };
            picture.keep(taken, title);
            return true;
        };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const later = (turn: number) => {
            const after = PICTURE_AFTER_MS[turn];
            if (after === undefined) return;
            timer = setTimeout(() => void take().then((done) => done || later(turn + 1)), after);
        };
        later(0);
        /** The screen is on its way out, and its page was pictured as that began. */
        let going = false;
        const leave = () => {
            // Only of a page that is known to stand as it opened.
            if (picture.leaving && !going && first.current?.visit === visit)
                under.current = take();
        };
        const unhear = picture.leaving?.((goes) => {
            if (goes) leave();
            going = goes;
        });
        // An app that is closed is first left.
        const away = AppState.addEventListener("change", (state) => {
            if (state === "inactive") leave();
        });
        return () => {
            clearTimeout(timer);
            away.remove();
            unhear?.();
            leave();
        };
    }, [key, visit, around]);
    return useCallback(() => {
        const last = under.current;
        under.current = null;
        return last;
    }, []);
}

/** One web view, from its start to its end. */
function Page({
    reader,
    timed,
    plain,
    onNoBootPage,
}: {
    reader: Reader;
    timed: (event: string) => void;
    plain: boolean;
    onNoBootPage: () => void;
}) {
    const view = useKeptView();
    const handle = useRef<WebPartHandle>(null);
    // Its first address stays: a new one would start the web app again.
    const [first] = useState(() => {
        const to = keptPath(view.shown?.path ?? idlePath(reader), view.visit);
        // By way of the page that takes the stored code, and then on to this one.
        return { life: view.life, visit: view.visit, path: plain ? to : bootPath(to) };
    });
    const sent = useRef(first.visit);
    /** Whether a page of this view has said anything. */
    const spoke = useRef(false);
    const around = useRef<HostInstance>(null);
    const picturing = usePagePictures(around);

    useEffect(() => {
        if (!view.listening || view.visit === sent.current) return;
        const { visit, shown } = view;
        sent.current = visit;
        const path = keptPath(shown?.path ?? idlePath(reader), visit);
        const send = () => handle.current?.tell({ type: "open", path });
        const under = picturing();
        // A screen that wants the view does not wait for a picture of the one before.
        if (shown || !under) return send();
        const long = new Promise((resolve) => setTimeout(resolve, LONGEST_PICTURING_MS));
        void Promise.race([under, long]).then(() => {
            if (keptView.state().visit === visit) send();
        });
    }, [view, reader, picturing]);

    /** Whether `web-part.tsx` is to act on a message. */
    const accept = (message: FromWeb, data: string) => {
        spoke.current = true;
        // Said by the view, whichever page it is on.
        if (message.type === "need-token" || message.type === "account-changed") return true;
        if (message.type === "code-wanted") {
            void handCode(handle, timed);
            return false;
        }
        if (message.type === "code-list") {
            void keepCode(message.paths);
            return false;
        }
        const words = readKeptWords(data);
        if (message.type === "ready") {
            if (words.visit === null) keptView.tooOld(first.life);
            else if (words.listening) keptView.listening(first.life);
            else {
                if (words.failed) keptView.stale();
                if (keptView.ready(words.visit)) timed("web_screen.ready");
            }
            return false;
        }
        // A choice is the team's, whichever of its pages made it.
        if (message.type === "view-choice") return true;
        const { visit, front, shown, ready } = keptView.state();
        // A late word of the page before.
        if (words.visit !== visit || !shown) return false;
        if (message.type === "edited") {
            keptView.handlers(shown.key)?.edited?.();
            return false;
        }
        if (message.type === "copy-wanted") {
            void giveCopy(handle, shown.key, visit);
            return false;
        }
        if (message.type === "copy-shown") {
            keptView.stored(visit);
            timed("web_screen.copy_shown");
            return false;
        }
        if (message.type === "load-failed") {
            keptView.broken(visit);
            return false;
        }
        if (message.type === "drawn") {
            keptView.drawn(visit);
            timed("web_screen.drawn");
            return false;
        }
        // The bar is its own screen's, in front or not. An empty one before the page is there
        // is the last word of the page before, as it was taken down.
        if (message.type === "bar") {
            const { title, buttons, menu } = message.bar;
            return ready || title !== "" || buttons.length > 0 || menu.length > 0;
        }
        // A link, a copy or a way back is taken only from the screen in front.
        if (front === shown.key) return true;
        if (message.type === "close") keptView.closedAway(shown.key);
        return false;
    };
    /** The screen that has the view, when it is the one in front. */
    const inFront = () => {
        const { front, shown } = keptView.state();
        return shown && front === shown.key ? keptView.handlers(shown.key) : undefined;
    };

    /** A tap in the bar reaches the page only while it is still the one that drew it. */
    const toBar = (bar: Bar | null, press: (id: string) => void) => {
        const { visit, shown } = keptView.state();
        if (!bar || !shown) return;
        keptView.handlers(shown.key)?.bar(bar, (id) => {
            if (keptView.state().visit === visit) press(id);
        });
    };

    return (
        <Portal hostName={view.shown?.key} style={StyleSheet.absoluteFill}>
            <View ref={around} collapsable={false} style={StyleSheet.absoluteFill}>
                <WebPart
                    ref={handle}
                    source={{ kind: "page", path: first.path }}
                    shownPath={view.shown?.path}
                    accept={accept}
                    onLost={(how) => {
                        if (how === "failed" && !spoke.current) onNoBootPage();
                        keptView.lost(how, first.life);
                    }}
                    onOpenLink={(url) => inFront()?.openLink(url)}
                    onClose={() => inFront()?.close()}
                    onBar={toBar}
                    onCopyLink={(url) => inFront()?.copyLink(url)}
                />
            </View>
        </Portal>
    );
}

const styles = StyleSheet.create({
    // Under everything and unseen, but in the window: a view outside it stops running its page.
    waiting: { position: "absolute", top: 0, bottom: 0, start: 0, end: 0, opacity: 0 },
});
