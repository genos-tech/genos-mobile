import { Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { type ComponentProps, useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { ErrorScreen } from "@/components/error-screen";
import { startData } from "@/features/data/data";
import { useTestPath } from "@/features/navigation/test-path";
import { startSession, useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { navigationTheme } from "@/theme/navigation";

export { ErrorScreen as ErrorBoundary };

/** A link straight to a sheet still has the tabs underneath. */
export const unstable_settings = { anchor: "(tabs)" };

// Held until the first screen is ready, so the app never shows a blank frame.
void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
    const t = useMessages();
    const scheme = useColorScheme();
    const session = useSessionState();
    const [failure, setFailure] = useState<Error | null>(null);
    const restoring = session.status === "restoring";
    const account = session.status === "signed-in" ? session.account : null;

    useTestPath(account !== null);
    useEffect(() => {
        startSession().catch(setFailure);
    }, []);
    useEffect(() => {
        if (account) void startData(account);
    }, [account]);
    useEffect(() => {
        if (!restoring || failure) void SplashScreen.hideAsync().catch(() => {});
    }, [restoring, failure]);

    if (failure) {
        const retry = () => {
            setFailure(null);
            startSession().catch(setFailure);
        };
        return <ErrorScreen error={failure} retry={retry} />;
    }
    // The launch screen stays up until it is known who is signed in.
    if (restoring) return null;

    const signedIn = session.status === "signed-in";
    const sheet = {
        presentation: "formSheet",
        sheetGrabberVisible: true,
        sheetAllowedDetents: [0.5, 1],
    } satisfies ComponentProps<typeof Stack.Screen>["options"];
    return (
        <ThemeProvider value={navigationTheme(scheme === "dark" ? "dark" : "light")}>
            <KeyboardProvider>
                <Stack>
                    <Stack.Protected guard={signedIn}>
                        {/* The title is what the back button of a screen over the tabs says. */}
                        <Stack.Screen
                            name="(tabs)"
                            options={{ headerShown: false, title: t.back }}
                        />
                        <Stack.Screen
                            name="ask"
                            options={{ title: t.ask.open, headerBackButtonDisplayMode: "minimal" }}
                        />
                        <Stack.Screen
                            name="capture"
                            options={{ ...sheet, title: t.capture.title }}
                        />
                        <Stack.Screen
                            name="account"
                            options={{ ...sheet, title: t.account.open }}
                        />
                    </Stack.Protected>
                    <Stack.Protected guard={!signedIn}>
                        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
                    </Stack.Protected>
                </Stack>
            </KeyboardProvider>
        </ThemeProvider>
    );
}
