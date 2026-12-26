/**
 * The place of a page of the web app in a screen. The one view the app keeps is moved here while
 * this screen is the last that was in front (`kept-view.ts`); until its page shows, and whenever
 * the view is elsewhere, the cover is up. With a web app that cannot be sent from page to page it
 * is a view of its own, as before.
 *
 * A page with `kept` (a note) shows only when what it was opened for is drawn on it, so nothing
 * changes in front of the person: the note itself, or the device's copy, which the page draws in
 * the note's own look while it loads. The app's own view of the copy is for when the editor cannot
 * show:
 * without a connection, when it does not load, or when it is very slow. Once it is on the screen,
 * only the person takes it away.
 *
 * A page with `picture` (a board, the dashboard, the settings) shows as it last opened until it is
 * drawn (`page-picture.tsx`).
 */
import { useFocusEffect, useNavigation } from "expo-router";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeOut, ReduceMotion } from "react-native-reanimated";
import { PortalHost } from "react-native-teleport";

import { ErrorScreen } from "@/components/error-screen";
import type { Taken } from "@/platform/page-picture";
import { WebPart } from "@/platform/web-part";
import { colors, motion } from "@/theme";
import type { StoredNote } from "@shared/kept-web";
import type { Bar } from "@shared/web-part";

import { keptView, useKeptView } from "./kept-view";
import { useViewOwner } from "./view-owner";

/** With nothing to see for this long, the device's copy comes in place of the animation. */
export const SLOW_MS = 5_000;
/** A page that never says its content is there counts as drawn after this. */
export const LONGEST_DRAW_MS = 10_000;
/** The same with a picture: nothing in it can be tapped, and the page may have nothing to draw. */
export const LONGEST_PICTURE_MS = 5_000;

/** What little changed since the picture was taken comes softly. */
const PICTURE_GOES = FadeOut.duration(motion.press).reduceMotion(ReduceMotion.Never);

/** The part of a native stack's navigation that is used here. */
interface TellsTransitions {
    addListener(
        event: "transitionStart",
        heard: (event: { data: { closing: boolean } }) => void
    ): () => void;
}

/** What a copy on the cover is told, and can ask. */
export interface CopyCover {
    /** `drawn`: the editor is ready, and waits for the person, who is reading the copy. */
    editor: "opening" | "offline" | "failed" | "drawn";
    onShow: () => void;
    onRetry: () => void;
}

export interface KeptContent {
    offline: boolean;
    /** The app's own view of the device's copy, for when the editor cannot show. */
    render?: (cover: CopyCover) => ReactNode;
    /** The device's copy, for the page to draw while it loads. */
    stored?: () => Promise<StoredNote | null>;
    /** The person wrote in the page: a copy from before is old. */
    edited?: () => void;
}

export interface PictureCover {
    /** `cover` is the picture of this page. */
    up: boolean;
    /** A new one, with the title that the bar had. */
    keep: (taken: Taken, title: string) => void;
    /** Another one as the person leaves: what they changed is on it. */
    leaving: boolean;
    /** The page came without what the picture shows. */
    gone: () => void;
}

export function KeptWebPart({
    path,
    cover,
    kept,
    picture,
    onOpenLink,
    onClose,
    onBar,
    onCopyLink,
}: {
    path: string;
    cover: ReactNode;
    /** The page is waited for until its content is drawn (`KeptContent`). */
    kept?: KeptContent;
    /** Of a page without `kept`: it is pictured, and waited for behind its picture. */
    picture?: PictureCover;
    onOpenLink: (url: string) => void;
    onClose: () => void;
    /** As on `WebPart`. */
    onBar: (bar: Bar | null, press: (id: string) => void) => void;
    onCopyLink: (url: string) => void;
}) {
    const key = `web-${useId()}`;
    const owner = useViewOwner();
    const view = useKeptView();
    const navigation = useNavigation<TellsTransitions>();
    const handlers = useRef({ onOpenLink, onClose, onBar, onCopyLink, kept, picture });
    useEffect(() => {
        handlers.current = { onOpenLink, onClose, onBar, onCopyLink, kept, picture };
    });
    /** The bar this screen holds: its title, and the visit that drew it. */
    const held = useRef<{ title: string; visit: number } | null>(null);
    const pictured = picture !== undefined;
    const leaving = picture?.leaving ?? false;

    useFocusEffect(
        useCallback(() => {
            if (!owner) return;
            keptView.want(
                { key, owner, path },
                {
                    openLink: (url) => handlers.current.onOpenLink(url),
                    close: () => handlers.current.onClose(),
                    bar: (bar, press) => {
                        held.current = { title: bar.title, visit: keptView.state().visit };
                        handlers.current.onBar(bar, press);
                    },
                    copyLink: (url) => handlers.current.onCopyLink(url),
                    stored: async () => (await handlers.current.kept?.stored?.()) ?? null,
                    edited: () => handlers.current.kept?.edited?.(),
                    picture: pictured
                        ? {
                              title: () => held.current?.title ?? "",
                              keep: (taken, title) => handlers.current.picture?.keep(taken, title),
                              leaving: leaving
                                  ? (heard) =>
                                        navigation.addListener("transitionStart", ({ data }) =>
                                            heard(data.closing)
                                        )
                                  : null,
                          }
                        : undefined,
                }
            );
            return () => keptView.blur(key);
        }, [key, owner, path, pictured, leaving, navigation])
    );
    useEffect(() => () => keptView.leave(key), [key]);

    const mine = view.owner === owner && view.shown?.key === key;
    // The buttons belonged to the page that is gone; the title is still this screen's own.
    useEffect(() => {
        const last = held.current;
        if (!last || (mine && !view.failed && last.visit === view.visit)) return;
        held.current = null;
        handlers.current.onBar({ title: last.title, buttons: [], menu: [] }, () => {});
    }, [mine, view.visit, view.failed]);

    const arrived = mine && view.ready && view.shown?.path === path;
    const copy = kept?.render;
    // Without a connection and without a copy, whatever the page says is all there is.
    const waits = kept ? !(kept.offline && !copy) : (picture?.up ?? false);
    /** The visit whose page was waited for long enough. */
    const [overdue, setOverdue] = useState(-1);
    // The page could not fetch the note: with a copy, that is the same as not loading.
    const broken = mine && view.broken && !view.drawn;
    /** The visit whose page showed nothing but the copy for too long. */
    const [stuck, setStuck] = useState(-1);
    const onlyCopy = mine && view.stored && !view.drawn && !kept?.offline;
    useEffect(() => {
        if (!onlyCopy) return;
        const timer = setTimeout(() => setStuck(view.visit), LONGEST_DRAW_MS);
        return () => clearTimeout(timer);
    }, [onlyCopy, view.visit]);
    // Such a page counts as not loaded too: the person gets another try.
    const hung = mine && view.stored && !view.drawn && stuck === view.visit;
    const failed = mine && (view.failed || ((broken || hung) && !!copy));
    /** The page shows the device's copy. Without a connection the app's own view says more. */
    const copied = mine && view.stored && kept !== undefined && !kept.offline && !failed;
    // Without a connection a page that says nothing has nothing to show, so it is not counted.
    const counted = waits && arrived && !view.drawn && !view.stored && !broken && !kept?.offline;
    useEffect(() => {
        if (!counted) return;
        const timer = setTimeout(
            () => {
                setOverdue(view.visit);
                handlers.current.picture?.gone();
            },
            pictured ? LONGEST_PICTURE_MS : LONGEST_DRAW_MS
        );
        return () => clearTimeout(timer);
    }, [counted, view.visit, pictured]);
    /** The visit whose page was put before the person: it is not covered again. */
    const [seen, setSeen] = useState(-1);
    /** The page itself shows what there is of it. */
    const live =
        arrived &&
        (!waits || view.drawn || broken || overdue === view.visit || seen === view.visit) &&
        !failed;

    /** The copy is on the screen; the person asked for the editor; the wait has been long. */
    const [up, setUp] = useState(false);
    const [asked, setAsked] = useState(false);
    const [late, setLate] = useState(false);
    // What the person is reading in the app's view is not changed for the page's copy.
    const drawn = live || (copied && !up);
    const lifted = drawn && (!up || asked || !copy);
    // The copy stands in where the editor cannot, or is very slow.
    if (copy && !up && !drawn && (kept.offline || failed || late)) setUp(true);
    if (lifted && live && seen !== view.visit) setSeen(view.visit);
    // Another try that failed too is over: the copy is taken away only when asked again.
    if (asked && failed) setAsked(false);
    // The editor has taken over: the next wait starts from nothing.
    if (lifted && (up || asked || late)) {
        setUp(false);
        setAsked(false);
        setLate(false);
    }
    // Counted only while this screen has the view.
    const waiting = mine && kept !== undefined && !drawn;
    useEffect(() => {
        if (!waiting) return;
        const timer = setTimeout(() => setLate(true), SLOW_MS);
        return () => clearTimeout(timer);
    }, [waiting]);

    if (view.unsupported) {
        return (
            <WebPart
                source={{ kind: "page", path }}
                cover={
                    kept?.offline && copy
                        ? copy({ editor: "offline", onShow: () => {}, onRetry: () => {} })
                        : // Never nothing: the view would be built anew when a cover appears.
                          (cover ?? <View />)
                }
                onOpenLink={onOpenLink}
                onClose={onClose}
                onBar={onBar}
                onCopyLink={onCopyLink}
            />
        );
    }
    // With a copy, a page that did not load takes nothing away: the copy stays where it is.
    if (failed && !copy) {
        return <ErrorScreen error={new Error("web part did not load")} retry={keptView.retry} />;
    }
    return (
        <View style={styles.fill}>
            {/* A screen reader must not reach a page that is not seen. */}
            <View
                style={StyleSheet.absoluteFill}
                accessibilityElementsHidden={!lifted}
                importantForAccessibility={lifted ? "auto" : "no-hide-descendants"}
            >
                <PortalHost name={key} style={StyleSheet.absoluteFill} />
            </View>
            {lifted ? null : (
                <Animated.View
                    style={styles.cover}
                    exiting={picture?.up ? PICTURE_GOES : undefined}
                >
                    {up && copy
                        ? copy({
                              editor: failed
                                  ? "failed"
                                  : drawn
                                    ? "drawn"
                                    : kept.offline
                                      ? "offline"
                                      : "opening",
                              onShow: () => setAsked(true),
                              onRetry: () => {
                                  setAsked(true);
                                  keptView.retry();
                              },
                          })
                        : cover}
                </Animated.View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    cover: {
        position: "absolute",
        top: 0,
        bottom: 0,
        start: 0,
        end: 0,
        backgroundColor: colors.background,
    },
});
