import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { useColorScheme } from "react-native";

import { ErrorScreen } from "@/components/error-screen";
import { useMessages } from "@/i18n";

export { ErrorScreen as ErrorBoundary };

/** A link straight to a sheet still has the tabs underneath. */
export const unstable_settings = { anchor: "(tabs)" };

// Held until the first screen is ready, so the app never shows a blank frame.
void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
    const t = useMessages();
    const scheme = useColorScheme();
    useEffect(() => {
        void SplashScreen.hideAsync().catch(() => {});
    }, []);
    return (
        <ThemeProvider value={scheme === "dark" ? DarkTheme : DefaultTheme}>
            <Stack>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen
                    name="capture"
                    options={{
                        title: t.capture.title,
                        presentation: "formSheet",
                        sheetGrabberVisible: true,
                        sheetAllowedDetents: [0.5, 1],
                    }}
                />
            </Stack>
        </ThemeProvider>
    );
}
