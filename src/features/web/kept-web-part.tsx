/**
 * The place of a page of the web app in a screen. The one view the app keeps is moved here while
 * this screen is the last that was in front (`kept-view.ts`); until its page shows, and whenever
 * the view is elsewhere, the cover is up. With a web app that cannot be sent from page to page it
 * is a view of its own, as before.
 */
import { useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useId, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { PortalHost } from "react-native-teleport";

import { ErrorScreen } from "@/components/error-screen";
import { WebPart } from "@/platform/web-part";
import { colors } from "@/theme";

import { keptView, useKeptView } from "./kept-view";
import { useViewOwner } from "./view-owner";

export function KeptWebPart({
    path,
    cover,
    onOpenLink,
    onClose,
}: {
    path: string;
    cover: ReactNode;
    onOpenLink: (url: string) => void;
    onClose: () => void;
}) {
    const key = `web-${useId()}`;
    const owner = useViewOwner();
    const view = useKeptView();
    const handlers = useRef({ onOpenLink, onClose });
    useEffect(() => {
        handlers.current = { onOpenLink, onClose };
    });

    useFocusEffect(
        useCallback(() => {
            if (!owner) return;
            keptView.want(
                { key, owner, path },
                {
                    openLink: (url) => handlers.current.onOpenLink(url),
                    close: () => handlers.current.onClose(),
                }
            );
            return () => keptView.blur(key);
        }, [key, owner, path])
    );
    useEffect(() => () => keptView.leave(key), [key]);

    if (view.unsupported) {
        return (
            <WebPart
                source={{ kind: "page", path }}
                cover={cover}
                onOpenLink={onOpenLink}
                onClose={onClose}
            />
        );
    }
    const mine = view.owner === owner && view.shown?.key === key;
    if (mine && view.failed) {
        return <ErrorScreen error={new Error("web part did not load")} retry={keptView.retry} />;
    }
    return (
        <View style={styles.fill}>
            <PortalHost name={key} style={StyleSheet.absoluteFill} />
            {mine && view.ready && view.shown?.path === path ? null : (
                <View style={styles.cover}>{cover}</View>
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
