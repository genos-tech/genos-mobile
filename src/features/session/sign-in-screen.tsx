import { useState } from "react";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useScreenOpened } from "@/features/navigation/use-screen-opened";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";

import { session, useSessionState } from "./session";
import { TEST_SESSION_ENABLED, testGrant } from "./test-session";

/** PLACEHOLDER sign-in screen. The real sign-in comes with the server's app sessions. */
export function SignInScreen() {
    const t = useMessages();
    const state = useSessionState();
    const [busy, setBusy] = useState(false);
    useScreenOpened("sign-in");
    const ended = state.status === "signed-out" && state.ended;

    const useTestSession = async () => {
        setBusy(true);
        try {
            await session.start(testGrant());
        } catch (error) {
            log.error("session.start_failed", { name: (error as Error).name });
            setBusy(false);
        }
    };

    return (
        <MessageView title={t.signIn.title} body={ended ? t.signIn.ended : t.signIn.notYet}>
            {TEST_SESSION_ENABLED ? (
                <Button title={t.signIn.test} disabled={busy} onPress={useTestSession} />
            ) : null}
        </MessageView>
    );
}
