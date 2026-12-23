import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/button";
import { FormScreen } from "@/components/form-screen";
import { Notice } from "@/components/notice";
import { TextField, type TextFieldRef } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { markScreenOpened } from "@/platform/simulator-check";

import { flow } from "./flow";
import { problemText } from "./problem";
import { signInWithCode } from "./sign-in";

/** The code from the authenticator app, or a recovery code, after the password was right. */
export function TwoStepScreen() {
    const t = useMessages();
    const router = useRouter();
    const [recovery, setRecovery] = useState(false);
    const [code, setCode] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const field = useRef<TextFieldRef>(null);

    // Going back, by button or by swipe, starts over at the password.
    useEffect(() => () => flow.set({ pending: null }), []);

    const submit = async (typed: string) => {
        if (busy) return;
        const entered = typed.replace(/[\s-]/g, "");
        if (recovery ? entered.length !== 12 : !/^\d{6}$/.test(entered)) {
            setProblem(recovery ? t.twoStep.noRecoveryCode : t.twoStep.noCode);
            field.current?.focus();
            return;
        }
        setBusy(true);
        setProblem(null);
        const refused = await signInWithCode(entered);
        setBusy(false);
        // Done, or the person went back while the answer was on its way.
        if (!refused || !flow.get().pending) return;
        if (refused.problem === "expired") {
            flow.set({ refused });
            router.back();
            return;
        }
        setProblem(problemText(t, refused));
        if (refused.problem === "wrong-code") {
            setCode("");
            field.current?.focus();
        }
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
                returnKeyType="go"
                submitBehavior="submit"
                onSubmitEditing={() => void submit(code)}
                style={{ fontVariant: ["tabular-nums"], letterSpacing: 2 }}
                testID="code"
            />
            {problem ? <Notice kind="error" text={problem} /> : null}
            <Button
                variant="primary"
                title={t.twoStep.submit}
                busy={busy}
                onPress={() => void submit(code)}
            />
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
