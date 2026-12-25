/** A page of the Genos web app as part of a screen: signed in, in the app's language, no menus. */
import { useRouter } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, View } from "react-native";

import { useOpenFile } from "@/features/files/use-files";
import { useSessionState } from "@/features/session/session";
import { useLanguage, useMessages } from "@/i18n";
import { WebPart } from "@/platform/web-part";
import { colors } from "@/theme";
import type { Reader } from "@shared/web-address";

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
}: {
    /** One of the pages in `shared/web-address.ts`. */
    page: (reader: Reader) => string;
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

    if (!teamId) return null;
    return (
        <WebPart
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
            onOpenLink={(url) => void open(url, fileName(url))}
            onClose={close}
        />
    );
}
