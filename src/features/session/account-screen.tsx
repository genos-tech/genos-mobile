import { Stack, useRouter } from "expo-router";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useScreenOpened } from "@/features/navigation/use-screen-opened";
import { useMessages } from "@/i18n";
import { format } from "@shared/format";

import { session, useSessionState } from "./session";

/** PLACEHOLDER account sheet: who is signed in, and sign out. */
export function AccountScreen() {
    const t = useMessages();
    const router = useRouter();
    const state = useSessionState();
    useScreenOpened("account");
    const name = state.status === "signed-in" ? state.account.name : "";
    return (
        <>
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.account.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <MessageView title={format(t.account.signedInAs, { name })}>
                <Button title={t.account.signOut} onPress={() => void session.signOut()} />
            </MessageView>
        </>
    );
}
