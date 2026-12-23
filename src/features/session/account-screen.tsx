import { Stack, useRouter } from "expo-router";
import { useState } from "react";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";
import { format } from "@shared/format";

import { session, useSessionState } from "./session";

/** Who is signed in, and signing out. More of the settings comes later. */
export function AccountScreen() {
    const t = useMessages();
    const router = useRouter();
    const state = useSessionState();
    const [leaving, setLeaving] = useState(false);
    const account = state.status === "signed-in" ? state.account : null;
    return (
        <>
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.account.close}
                    onPress={() => router.back()}
                />
            </Stack.Toolbar>
            <MessageView
                onLayout={() => markScreenOpened("account")}
                title={format(t.account.signedInAs, { name: account?.name ?? "" })}
                body={account?.email}
            >
                <Button
                    title={t.account.signOut}
                    busy={leaving}
                    onPress={() => {
                        setLeaving(true);
                        void session.signOut();
                    }}
                />
            </MessageView>
        </>
    );
}
