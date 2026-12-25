/**
 * A page of the Genos web app as part of a screen: signed in, in the app's language, no menus. The
 * screen has one top bar, the app's: the page's title and actions are in it.
 */
import * as Clipboard from "expo-clipboard";
import { Stack, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, View } from "react-native";

import { useOpenFile } from "@/features/files/use-files";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { WebPart } from "@/platform/web-part";
import { colors } from "@/theme";
import { openable } from "@shared/safe-link";
import type { Reader } from "@shared/web-address";
import type { Bar } from "@shared/web-part";

import { PageBar } from "./page-bar";

/** How long the title says that the link was copied, as on a task. */
const COPIED_MS = 1_600;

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
}: {
    /** One of the pages in `shared/web-address.ts`. */
    page: (reader: Reader) => string;
    /** Shown over the tabs: it goes away when a link of it leads to another screen of the app. */
    modal?: boolean;
    /** The bar's title while the page says none. Required: what is set here is what the bar says. */
    title: string;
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
    const shown = copied ? t.tasks.copied : held?.bar.title || title;

    if (!teamId) return null;
    return (
        <>
            <Stack.Screen options={{ title: shown }} />
            {held ? <PageBar bar={held.bar} press={held.press} /> : null}
            <WebPart
                onBar={hold}
                onCopyLink={(url) => void copy(url)}
                source={{ kind: "page", path: page({ teamId, language }) }}
                cover={
                    <View
                        style={{
                            flex: 1,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: colors.background,
                        }}
                    >
                        <ActivityIndicator
                            accessibilityLabel={t.loading}
                            color={colors.textTertiary}
                        />
                    </View>
                }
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
