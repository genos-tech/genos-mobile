import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { Image, View } from "react-native";

import { Button } from "@/components/button";
import { FormScreen, InSight } from "@/components/form-screen";
import { GenosMark } from "@/components/genos-mark";
import { Notice } from "@/components/notice";
import { Press } from "@/components/press";
import { FieldCard, TextField, type TextFieldRef } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useInvitation } from "@/features/teams/invitation";
import { useMessages } from "@/i18n";
import { AppleButton } from "@/platform/apple-sign-in";
import { openWebsite } from "@/platform/browser";
import { HumanCheck, type HumanCheckHandle, humanCheckKey } from "@/platform/human-check";
import { markScreenOpened } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing } from "@/theme";
import type { Refused } from "@shared/app-session";

import { flow, useFlow } from "./flow";
import { AppleAccount } from "./apple-account";
import { PasskeyIcon } from "./passkey-icon";
import { problemText } from "./problem";
import { session, useSessionState, useSignOutUnconfirmed } from "./session";
import {
    findWays,
    signInForTest,
    signInWithApple,
    signInWithBrowser,
    signInWithPasskey,
    signInWithPassword,
} from "./sign-in";
import { TEST_SESSION_ENABLED } from "./test-session";

type Way = "password" | "passkey" | "apple" | "google" | "github" | "test";

const ICON = { width: 20, height: 20 };
const google = <Image source={require("../../../assets/google.png")} style={ICON} />;
const github = (
    <Image
        source={require("../../../assets/github.png")}
        style={[ICON, { tintColor: colors.text }]}
    />
);

export function SignInScreen() {
    const t = useMessages();
    const router = useRouter();
    const invited = useInvitation() !== null;
    const { pending, refused, apple, passkey, signup } = useFlow();
    /** Came back from the terms of a new account, to use the account they have. */
    const [wentBack, setWentBack] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [missing, setMissing] = useState<"email" | "password" | null>(null);
    const [running, setRunning] = useState<Way | null>(null);
    const emailField = useRef<TextFieldRef>(null);
    const passwordField = useRef<TextFieldRef>(null);
    const check = useRef<HumanCheckHandle>(null);

    useTestPress("sign-in-email", () => emailField.current?.focus());

    useEffect(() => {
        void findWays();
    }, []);

    useEffect(() => {
        if (pending) router.push("/two-step");
    }, [pending, router]);

    const run = async (way: Way, signIn: () => Promise<Refused | null>) => {
        if (running) return;
        setRunning(way);
        setMissing(null);
        setWentBack(false);
        flow.set({ refused: null });
        const problem = await signIn();
        setRunning(null);
        flow.set({ refused: problem });
    };

    const submit = () => {
        const address = email.trim();
        if (!address || !password) {
            setMissing(address ? "password" : "email");
            (address ? passwordField : emailField).current?.focus();
            return;
        }
        void run("password", async () => {
            const problem = await signInWithPassword(
                address,
                password,
                await check.current?.take()
            );
            // Not kept longer than needed. The person types it again after a wrong one.
            if (!problem || problem.problem === "credentials") setPassword("");
            return problem;
        });
    };

    const problem =
        missing === "email"
            ? t.signInProblem.noEmail
            : missing === "password"
              ? t.signInProblem.noPassword
              : refused && problemText(t, refused);

    if (signup) {
        const back = () => {
            flow.set({ signup: null, refused: null });
            setWentBack(true);
        };
        return <AppleAccount signup={signup} onBack={back} />;
    }
    return (
        <FormScreen bare onLayout={() => markScreenOpened("sign-in")}>
            <View style={{ gap: spacing.sm }}>
                <GenosMark size={48} />
                <ThemedText
                    variant="largeTitle"
                    accessibilityRole="header"
                    style={{ fontWeight: "700" }}
                >
                    {t.signIn.title}
                </ThemedText>
                {/* What Genos is for, before anything is asked. */}
                <ThemedText variant="secondary" lineBreakStrategyIOS="standard">
                    {t.welcome.about}
                </ThemedText>
            </View>
            <SignedOutNotice />
            {invited ? <Notice kind="info" text={t.signIn.invited} /> : null}
            {wentBack ? <Notice kind="info" text={t.appleAccount.useOther} /> : null}
            <FieldCard>
                <TextField
                    ref={emailField}
                    label={t.signIn.email}
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    textContentType="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => passwordField.current?.focus()}
                    testID="email"
                />
                <PasswordField
                    ref={passwordField}
                    value={password}
                    onChangeText={setPassword}
                    onSubmitEditing={submit}
                />
            </FieldCard>
            {humanCheckKey ? (
                <HumanCheck ref={check} siteKey={humanCheckKey} language={t.languageCode} />
            ) : null}
            {!problem ? null : missing ? (
                // The field that is missing takes the typing, and the form goes there.
                <Notice kind="error" text={problem} />
            ) : (
                // Of the buttons far under it, it can be out of sight.
                <InSight>
                    <Notice kind="error" text={problem} />
                </InSight>
            )}
            <Button
                variant="primary"
                title={t.signIn.submit}
                busy={running === "password"}
                disabled={running !== null && running !== "password"}
                onPress={submit}
            />
            <Button
                variant="link"
                title={t.signIn.forgot}
                accessibilityRole="link"
                accessibilityHint={t.signIn.opensBrowser}
                onPress={() => void openWebsite("/signin")}
            />
            {/* A button, not a small link at the end: a new person has nothing else to do here. */}
            <Button
                variant="neutral"
                title={t.signIn.create}
                accessibilityRole="link"
                accessibilityHint={t.signIn.opensBrowser}
                onPress={() => void openWebsite("/signup")}
            />
            <Divider>{t.signIn.or}</Divider>
            {passkey ? (
                <Button
                    variant="neutral"
                    icon={<PasskeyIcon />}
                    title={t.signIn.passkey}
                    busy={running === "passkey"}
                    disabled={running !== null && running !== "passkey"}
                    onPress={() => void run("passkey", signInWithPasskey)}
                />
            ) : null}
            {!apple ? null : running === "apple" ? (
                <Button variant="neutral" title={t.signIn.apple} busy onPress={() => {}} />
            ) : (
                <AppleButton
                    disabled={running !== null}
                    onPress={() => void run("apple", signInWithApple)}
                />
            )}
            {(["google", "github"] as const).map((provider) => (
                <Button
                    key={provider}
                    variant="neutral"
                    icon={provider === "google" ? google : github}
                    title={t.signIn[provider]}
                    busy={running === provider}
                    disabled={running !== null && running !== provider}
                    onPress={() => void run(provider, () => signInWithBrowser(provider))}
                />
            ))}
            {/* The privacy policy and the terms, also for who has not signed in yet. */}
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    columnGap: spacing.md,
                }}
            >
                {(["terms", "privacy"] as const).map((page) => (
                    <Button
                        key={page}
                        variant="link"
                        title={t.appleAccount[page]}
                        accessibilityRole="link"
                        accessibilityHint={t.signIn.opensBrowser}
                        onPress={() => void openWebsite(`/${page}`)}
                    />
                ))}
            </View>
            {TEST_SESSION_ENABLED ? (
                <Button
                    variant="link"
                    title={t.signIn.test}
                    disabled={running !== null}
                    onPress={() => void run("test", signInForTest)}
                />
            ) : null}
        </FormScreen>
    );
}

function PasswordField({
    ref,
    ...props
}: {
    ref: Ref<TextFieldRef>;
    value: string;
    onChangeText: (text: string) => void;
    onSubmitEditing: () => void;
}) {
    const t = useMessages();
    const [shown, setShown] = useState(false);
    return (
        <TextField
            ref={ref}
            label={t.signIn.password}
            secureTextEntry={!shown}
            textContentType="password"
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            returnKeyType="go"
            submitBehavior="submit"
            testID="password"
            {...props}
        >
            <Press
                accessibilityRole="button"
                accessibilityLabel={shown ? t.signIn.hidePassword : t.signIn.showPassword}
                onPress={() => setShown(!shown)}
                style={{
                    minWidth: MIN_TOUCH,
                    minHeight: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                }}
            >
                <SymbolView
                    name={shown ? "eye.slash" : "eye"}
                    size={22}
                    tintColor={colors.textSecondary}
                />
            </Press>
        </TextField>
    );
}

/** Why the person is here, when they did not just open the app for the first time. */
function SignedOutNotice() {
    const t = useMessages();
    const state = useSessionState();
    const unconfirmed = useSignOutUnconfirmed();
    const [trying, setTrying] = useState(false);
    if (unconfirmed) {
        const tryNow = async () => {
            setTrying(true);
            await session.finishSignOut();
            setTrying(false);
        };
        return (
            <Notice kind="info" text={t.signIn.unconfirmed}>
                <Button
                    variant="link"
                    title={t.signIn.tryNow}
                    busy={trying}
                    onPress={() => void tryNow()}
                />
            </Notice>
        );
    }
    return state.status === "signed-out" && state.ended ? (
        <Notice kind="info" text={t.signIn.ended} />
    ) : null;
}

function Divider({ children }: { children: ReactNode }) {
    const line = <View style={{ flex: 1, height: 1, backgroundColor: colors.separator }} />;
    return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
            {line}
            <ThemedText variant="footnote">{children}</ThemedText>
            {line}
        </View>
    );
}
