/**
 * A page of the Genos web app as part of a screen: signed in, in the app's language, no menus. The
 * screen has one top bar, the app's: the page's title and actions are in it.
 */
import * as Clipboard from "expo-clipboard";
import { Stack, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

import { TakingShape } from "@/components/loading/taking-shape";
import { useOpenFile } from "@/features/files/use-files";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { pageShape } from "@shared/loading-shape";
import { openable } from "@shared/safe-link";
import type { Reader } from "@shared/web-address";
import type { Bar } from "@shared/web-part";

import { type KeptContent, KeptWebPart } from "./kept-web-part";
import { PageBar } from "./page-bar";
import { PagePictureView, usePagePicture } from "./page-picture";

/** How long the title says that the link was copied, as on a task. */
const COPIED_MS = 1_600;
const noPress = () => {};

/** What stands last in the address of a file. Only a name to show: it decides nothing. */
function fileName(url: string): string {
    const last = url.split(/[?#]/)[0]!.split("/").pop() ?? "";
    try {
        return decodeURIComponent(last);
    } catch {
        return last;
    }
}

export function GenosPage({
    page,
    modal = false,
    title,
    kept,
    picture,
    toolbar,
}: {
    /** One of the pages in `shared/web-address.ts`. */
    page: (reader: Reader) => string;
    /** Shown over the tabs: it goes away when a link of it leads to another screen of the app. */
    modal?: boolean;
    /** The bar's title while the page says none. Required: what is set here is what the bar says. */
    title: string;
    /** For a page that shows only once its content is drawn (`kept-web-part.tsx`). */
    kept?: KeptContent;
    /**
     * For a page that shows as it last opened while it loads (`page-picture.tsx`). `"opening"`: it
     * is pictured only then, for a page on which something may show that is not to be kept.
     */
    picture?: "opening" | "leaving";
    /**
     * For a screen with buttons of its own beside the page's: it draws the one bar. A second
     * toolbar on the same side would replace the first.
     */
    toolbar?: (bar: Bar | null, press: (id: string) => void) => ReactNode;
}) {
    const t = useMessages();
    const router = useRouter();
    const language = useLanguage();
    // A file of the note in the viewer; everything else in its own screen or in the browser.
    const open = useOpenFile();
    const session = useSessionState();
    const teamId = session.status === "signed-in" ? session.account.teamId : null;
    const close = useCallback(
        () => (router.canGoBack() ? router.back() : router.replace("/")),
        [router]
    );
    const [held, setHeld] = useState<{ bar: Bar; press: (id: string) => void } | null>(null);
    const hold = useCallback(
        (bar: Bar | null, press: (id: string) => void) => setHeld(bar && { bar, press }),
        []
    );
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), COPIED_MS);
        return () => clearTimeout(timer);
    }, [copied]);
    const copy = async (url: string) => {
        await Clipboard.setStringAsync(url);
        haptics.success();
        AccessibilityInfo.announceForAccessibility(t.tasks.copied);
        setCopied(true);
    };
    const path = teamId ? page({ teamId, language }) : null;
    const { image, keep, gone } = usePagePicture(picture ? path : null);
    const shown = copied ? t.tasks.copied : held?.bar.title || image?.title || title;

    if (path === null) return null;
    return (
        <>
            <Stack.Screen options={{ title: shown }} />
            {toolbar ? (
                toolbar(held?.bar ?? null, held?.press ?? noPress)
            ) : held ? (
                <PageBar bar={held.bar} press={held.press} />
            ) : null}
            <KeptWebPart
                onBar={hold}
                onCopyLink={(url) => void copy(url)}
                path={path}
                cover={
                    image === undefined ? null : image ? (
                        <PagePictureView image={image} />
                    ) : (
                        <TakingShape shape={pageShape(path)} />
                    )
                }
                picture={
                    picture
                        ? { up: !!image, keep, gone, leaving: picture === "leaving" }
                        : undefined
                }
                kept={kept}
                onOpenLink={(url) => {
                    const target = openable(url);
                    if (modal && target && "app" in target && router.canDismiss())
                        router.dismissAll();
                    void open(url, fileName(url));
                }}
                onClose={close}
            />
        </>
    );
}
