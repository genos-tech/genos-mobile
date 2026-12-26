/**
 * The picture of a page of the web app as it last opened (`shared/page-pictures.ts`), in place of
 * the outline while the page loads: a board, the dashboard and the settings are there at the tap.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, StyleSheet, useColorScheme, useWindowDimensions, View } from "react-native";

import { Light } from "@/components/loading/light";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import type { Taken } from "@/platform/page-picture";
import { announce } from "@/platform/screen-reader";
import { colors } from "@/theme";
import type { PagePicture } from "@shared/page-pictures";

/** The device answers sooner than this. If not, the outline comes. */
export const READ_MS = 150;
/** Nothing in a picture can be tapped: a wait that is felt is shown. */
export const FELT_MS = 800;

/** `image`: `undefined` while the device is asked, `null` when it has none that fits. */
export function usePagePicture(path: string | null) {
    const state = useDataState();
    const pictures = state.status === "ready" ? state.data.pagePictures : null;
    const { width, fontScale } = useWindowDimensions();
    const look = `${useColorScheme() === "dark" ? "dark" : "light"}:${fontScale}`;
    const [found, setFound] = useState<{ path: string; image: PagePicture | null } | null>(null);
    const [late, setLate] = useState(false);
    const [openedAt] = useState(() => Date.now());

    useEffect(() => {
        if (path === null || !pictures) return;
        let on = true;
        void pictures.read(path).then((image) => {
            if (!on) return;
            if (image) log.timing("web_picture.read", { ms: Date.now() - openedAt });
            // One that was taken meanwhile is newer.
            setFound((last) => (last?.path === path ? last : { path, image }));
        });
        return () => {
            on = false;
        };
    }, [path, pictures, openedAt]);
    useEffect(() => {
        const timer = setTimeout(() => setLate(true), READ_MS);
        return () => clearTimeout(timer);
    }, []);

    const keep = useCallback(
        (taken: Taken, title: string) => {
            if (path === null || !pictures) return;
            const { png, width, height } = taken;
            const image = { png, width, height, look, title };
            // For the next time this screen waits, as when it is come back to.
            setFound({ path, image });
            void pictures.keep(path, image);
        },
        [path, pictures, look]
    );
    const gone = useCallback(() => {
        if (path === null || !pictures) return;
        setFound({ path, image: null });
        void pictures.remove(path);
    }, [path, pictures]);

    const image = useMemo(() => {
        if (path === null) return null;
        if (found?.path !== path) return late ? null : undefined;
        const fits = found.image?.look === look && Math.abs(found.image.width - width) < 1;
        return fits ? found.image : null;
    }, [path, found, late, look, width]);
    return { image, keep, gone };
}

export function PagePictureView({ image }: { image: PagePicture }) {
    const t = useMessages();
    const [felt, setFelt] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setFelt(true), FELT_MS);
        return () => clearTimeout(timer);
    }, []);
    // As the outline does, and only for a wait that is felt.
    useEffect(() => (felt ? announce(t.loading) : undefined), [felt, t]);
    return (
        <View
            accessible
            accessibilityLabel={t.loading}
            accessibilityState={{ busy: true }}
            testID="page-picture"
            style={{ flex: 1, backgroundColor: colors.background, overflow: "hidden" }}
        >
            {/* Not `expo-image`, which writes what it shows to the device. */}
            <Image
                testID="page-picture-image"
                source={{ uri: `data:image/png;base64,${image.png}` }}
                // In its own size from the top, where the page has the same things.
                style={{ width: image.width, height: image.height }}
                accessible={false}
                fadeDuration={0}
            />
            {felt ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="none">
                    <Light />
                </View>
            ) : null}
        </View>
    );
}
