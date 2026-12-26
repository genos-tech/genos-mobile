/**
 * The place of a page of the web app in a screen. The one view the app keeps is moved here while
 * this screen is the last that was in front (`kept-view.ts`); until its page shows, and whenever
 * the view is elsewhere, the cover is up. With a web app that cannot be sent from page to page it
 * is a view of its own, as before.
 *
 * With a copy of what the page is opened for, the copy is the cover, and it stays until the page
 * has that drawn: the two are never seen together, and nothing blank stands between them.
 */
import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { PortalHost } from "react-native-teleport";

import { ErrorScreen } from "@/components/error-screen";
import { WebPart } from "@/platform/web-part";
import { colors } from "@/theme";
import type { Bar } from "@shared/web-part";

import { keptView, useKeptView } from "./kept-view";
import { useViewOwner } from "./view-owner";

/** A page that never says its content is there is shown all the same after this. */
export const LONGEST_DRAW_MS = 10_000;

/** What a copy on the cover is told, and can ask. */
export interface CopyCover {
    /** `drawn`: the page is ready, and waits for the person, who reads further down. */
    editor: "opening" | "offline" | "failed" | "drawn";
    /** The person moved the copy: taking it away by itself would move what they read. */
    onMoved: () => void;
    onShow: () => void;
    onRetry: () => void;
}

export function KeptWebPart({
    path,
    cover,
    kept,
    onOpenLink,
    onClose,
    onBar,
    onCopyLink,
}: {
    path: string;
    cover: ReactNode;
    /** Takes the place of `cover` when the device has the content. */
    kept?: { offline: boolean; render: (cover: CopyCover) => ReactNode };
    onOpenLink: (url: string) => void;
    onClose: () => void;
    /** As on `WebPart`. */
    onBar: (bar: Bar | null, press: (id: string) => void) => void;
    onCopyLink: (url: string) => void;
}) {
    const key = `web-${useId()}`;
    const owner = useViewOwner();
    const view = useKeptView();
    const handlers = useRef({ onOpenLink, onClose, onBar, onCopyLink });
    useEffect(() => {
        handlers.current = { onOpenLink, onClose, onBar, onCopyLink };
    });
    /** The bar this screen holds: its title, and the visit that drew it. */
    const held = useRef<{ title: string; visit: number } | null>(null);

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
                }
            );
            return () => keptView.blur(key);
        }, [key, owner, path])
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
    const holds = kept !== undefined;
    /** The visit whose page was waited for long enough. */
    const [overdue, setOverdue] = useState(-1);
    // Without a connection a page that says nothing has nothing to show, so it is not counted.
    const counted = holds && arrived && !view.drawn && !kept?.offline;
    useEffect(() => {
        if (!counted) return;
        const timer = setTimeout(() => setOverdue(view.visit), LONGEST_DRAW_MS);
        return () => clearTimeout(timer);
    }, [counted, view.visit]);
    /** The visit in which the person moved the copy, and the one in which they asked to go on. */
    const [moved, setMoved] = useState(-1);
    const [asked, setAsked] = useState(-1);
    // Once it was waited for, it stays drawn: a copy never comes back over an editor in use.
    const drawn = arrived && (view.drawn || overdue === view.visit);
    const failed = mine && view.failed;
    const lifted = kept ? drawn && (moved !== view.visit || asked === view.visit) : arrived;

    if (view.unsupported) {
        return (
            <WebPart
                source={{ kind: "page", path }}
                cover={
                    kept
                        ? kept.render({
                              editor: kept.offline ? "offline" : "opening",
                              onMoved: () => {},
                              onShow: () => {},
                              onRetry: () => {},
                          })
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
    if (failed && !kept) {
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
                <View style={styles.cover}>
                    {kept
                        ? kept.render({
                              editor: failed
                                  ? "failed"
                                  : drawn
                                    ? "drawn"
                                    : kept.offline
                                      ? "offline"
                                      : "opening",
                              onMoved: () => setMoved(view.visit),
                              onShow: () => setAsked(view.visit),
                              onRetry: keptView.retry,
                          })
                        : cover}
                </View>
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
