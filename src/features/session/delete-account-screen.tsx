import { useRouter } from "expo-router";
import { Linking } from "react-native";

import { SheetClose } from "@/components/sheet-close";
import { useLanguage } from "@/i18n";
import { WebPart } from "@/platform/web-part";
import { openable } from "@shared/safe-link";
import { accountPage } from "@shared/web-address";

/**
 * Deleting the account, for who is in no team. The page is the web's, signed in as this app is,
 * with the same questions as in the settings; a deleted account ends the session by itself.
 */
export function DeleteAccountScreen() {
    const router = useRouter();
    const language = useLanguage();
    return (
        <>
            <SheetClose />
            <WebPart
                source={{ kind: "page", path: accountPage(language) }}
                onClose={() => router.back()}
                onOpenLink={(url) => {
                    const target = openable(url);
                    if (!target) return;
                    // No screen of the app is open to who is in no team: everything goes outside.
                    void Linking.openURL("url" in target ? target.url : url).catch(() => {});
                }}
            />
        </>
    );
}
