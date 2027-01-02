import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { Notice } from "@/components/notice";
import { TextField, type TextFieldRef } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { closePasskeySheet } from "@/platform/passkey";
import { markScreenOpened } from "@/platform/simulator-check";
import type { Refused } from "@shared/app-session";

import { flow, useFlow } from "./flow";
import { PasskeyIcon } from "./passkey-icon";
import { problemText } from "./problem";
import { confirmWithPasskey, signInWithCode } from "./sign-in";

/** The code from the authenticator app, a recovery code or a passkey, after the password was right. */
export function TwoStepScreen() {
    const t = useMessages();
    const router = useRouter();
    const [recovery, setRecovery] = useState(false);
    const [code, setCode] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    const { passkeyStep } = useFlow();
    const [running, setRunning] = useState<"code" | "passkey" | null>(null);
    const busy = running !== null;
    const field = useRef<TextFieldRef>(null);

    // Going back, by button or by swipe, starts over at the password.
    useEffect(
        () => () => {
            flow.set({ pending: null, passkeyStep: false });
            closePasskeySheet();
        },
        []
    );

    const run = async (way: "code" | "passkey", prove: () => Promise<Refused | null>) => {
        setRunning(way);
        setProblem(null);
        const refused = await prove();
        setRunning(null);
        // Done, or the person went back while the answer was on its way.
        if (!refused || !flow.get().pending) return;
        if (refused.problem === "expired") {
            flow.set({ refused });
            router.back();
            return;
        }
        const passkey = refused.problem === "passkey-refused";
        setProblem(passkey ? t.twoStep.passkeyRefused : problemText(t, refused));
        if (refused.problem === "wrong-code") {
            setCode("");
            field.current?.focus();
        }
    };

    const submit = async (typed: string) => {
        if (busy) return;
        const entered = typed.replace(/[\s-]/g, "");
        if (recovery ? entered.length !== 12 : !/^\d{6}$/.test(entered)) {
            setProblem(recovery ? t.twoStep.noRecoveryCode : t.twoStep.noCode);
            field.current?.focus();
            return;
        }
        await run("code", () => signInWithCode(entered));
    };

    const change = (typed: string) => {
        setCode(typed);
        // The app's code is complete at six digits, also when the keyboard filled it in.
        if (!recovery && /^\d{6}$/.test(typed.replace(/\s/g, ""))) void submit(typed);
    };

    return (
        <FormScreen onLayout={() => markScreenOpened("two-step")}>
            <ThemedText>{recovery ? t.twoStep.recoveryBody : t.twoStep.appBody}</ThemedText>
            <TextField
                // A new field: the keyboard and the autofill change with the kind of code.
                key={recovery ? "recovery" : "app"}
                ref={field}
                autoFocus
                label={recovery ? t.twoStep.recoveryCode : t.twoStep.code}
                value={code}
                onChangeText={change}
                keyboardType={recovery ? "ascii-capable" : "number-pad"}
                textContentType={recovery ? "none" : "oneTimeCode"}
                autoComplete={recovery ? "off" : "one-time-code"}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                // The number pad has no such key: the system then draws a second "Go" button over
                // it, beside "Verify". Six digits go by themselves.
                returnKeyType={recovery ? "go" : "default"}
                submitBehavior="submit"
                onSubmitEditing={() => void submit(code)}
                style={{ fontVariant: ["tabular-nums"], letterSpacing: 2 }}
                testID="code"
            />
            {problem ? <Notice kind="error" text={problem} /> : null}
            <Button
                variant="primary"
                title={t.twoStep.submit}
                busy={running === "code"}
                disabled={running === "passkey"}
                onPress={() => void submit(code)}
            />
            {passkeyStep ? (
                <Button
                    variant="neutral"
                    icon={<PasskeyIcon />}
                    title={t.twoStep.usePasskey}
                    busy={running === "passkey"}
                    disabled={running === "code"}
                    onPress={() => void run("passkey", confirmWithPasskey)}
                />
            ) : null}
            <Button
                variant="link"
                title={recovery ? t.twoStep.useApp : t.twoStep.useRecovery}
                disabled={busy}
                onPress={() => {
                    setRecovery(!recovery);
                    setCode("");
                    setProblem(null);
                }}
            />
        </FormScreen>
    );
}
