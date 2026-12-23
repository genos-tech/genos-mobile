import { useState } from "react";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { markScreenOpened } from "@/platform/simulator-check";

import { session, useSessionState } from "./session";
import { TEST_SESSION_ENABLED, testGrant } from "./test-session";

/** PLACEHOLDER sign-in screen. The real sign-in comes with the server's app sessions. */
export function SignInScreen() {
    const t = useMessages();
    const state = useSessionState();
    const [busy, setBusy] = useState(false);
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
        <MessageView
            title={t.signIn.title}
            body={ended ? t.signIn.ended : t.signIn.notYet}
            // For the simulator job. This screen can be laid out again while it is being
            // replaced, and must not then be recorded over the screen that follows it.
            onLayout={() => {
                if (session.state.status === "signed-out") markScreenOpened("sign-in");
            }}
        >
            {TEST_SESSION_ENABLED ? (
                <Button title={t.signIn.test} disabled={busy} onPress={useTestSession} />
            ) : null}
        </MessageView>
    );
}
