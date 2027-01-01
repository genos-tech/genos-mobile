import { Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { useColorScheme, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { PortalProvider } from "react-native-teleport";

import { AndroidSheet } from "@/components/android-sheet";
import { ErrorScreen } from "@/components/error-screen";
import { useChoicesReady } from "@/features/choices/choices";
import { pauseData, startData } from "@/features/data/data";
import { CallMark } from "@/features/huddle/call-mark";
import { RingCard } from "@/features/huddle/ring-card";
import { useWaitingLink } from "@/features/links/waiting-link";
import { KeptPlace } from "@/features/navigation/kept-place";
import { useTestPath } from "@/features/navigation/test-path";
import { useChangingTeam } from "@/features/teams/change-team";
import { TeamGone } from "@/features/teams/team-gone";
import { PushHost } from "@/features/push/push-host";
import { SafetyToast } from "@/features/safety/safety-toast";
import { startSession, useSessionState } from "@/features/session/session";
import { ShareHost } from "@/features/share/share-host";
import { useOutdated } from "@/features/update/update";
import { WorkingHost } from "@/features/working/working-host";
import { PictureCheck } from "@/features/web-check/picture-check";
import { WebPartCheck } from "@/features/web-check/web-part-check";
import { NotNotified } from "@/features/chat/not-notified";
import { KeptViewKeeper } from "@/features/web/kept-view-keeper";
import { useMessages } from "@/i18n";
import { colors, useLargeText } from "@/theme";
import { navigationTheme, sheetBar, solidBar } from "@/theme/navigation";
import { isOpen } from "@shared/session";

export { ErrorScreen as ErrorBoundary };

/** A link straight to a sheet still has the tabs underneath. */
export const unstable_settings = { anchor: "(tabs)" };

// Held until the first screen is ready, so the app never shows a blank frame.
void SplashScreen.preventAutoHideAsync().catch(() => {});

function Root() {
    const t = useMessages();
    const scheme = useColorScheme();
    const largeText = useLargeText();
    const session = useSessionState();
    const [failure, setFailure] = useState<Error | null>(null);
    /** Then there is only one screen, and nothing else is needed for it. */
    const outdated = useOutdated();
    const restoring = !outdated && session.status === "restoring";
    const account = session.status === "signed-in" ? session.account : null;
    /** The app itself opens, and loads anything, only once it is clear for whom. */
    const open = account && isOpen(account) ? account : null;
    /** While another team opens, no screen of either is there. */
    const changing = useChangingTeam() !== null;
    const inTeam = !outdated && open !== null && !changing;
    /** At the start only: the first screen is drawn as the person left it. */
    const choicesReady = useChoicesReady();
    const [launched, setLaunched] = useState(false);
    const waiting = !launched && (restoring || (inTeam && !choicesReady));
    if (!launched && !waiting) setLaunched(true);
    const placedRef = useRef(false);

    useTestPath(open !== null && !waiting);
    useWaitingLink(waiting, open !== null);
    useEffect(() => {
        startSession().catch(setFailure);
    }, []);
    useEffect(() => {
        // A version that is too old sends nothing more. What waits is sent by the next one.
        if (outdated) void pauseData();
        else if (open) void startData(open);
    }, [open, outdated]);
    useEffect(() => {
        if (!waiting || failure) void SplashScreen.hideAsync().catch(() => {});
    }, [waiting, failure]);

    if (failure && !outdated) {
        const retry = () => {
            setFailure(null);
            startSession().catch(setFailure);
        };
        return <ErrorScreen error={failure} retry={retry} />;
    }
    // The launch screen stays up until it is known who is signed in, and what they had chosen.
    if (waiting) return null;

    // At the large text sizes a low sheet shows a row or two: it opens to its full height.
    const upFrom = (height: number) => (largeText ? [1] : [height, 1]);
    // Android draws no top bar on a sheet, and with it neither the title nor "Done": a sheet with
    // a bar is a screen of its own there. One without a bar stays a sheet.
    const sheet = {
        presentation: Platform.OS === "android" ? "modal" : "formSheet",
        sheetGrabberVisible: true,
        sheetAllowedDetents: upFrom(0.5),
        contentStyle: { backgroundColor: colors.raised },
    } satisfies ComponentProps<typeof Stack.Screen>["options"];
    return (
        <ThemeProvider value={navigationTheme(scheme === "dark" ? "dark" : "light")}>
            <KeyboardProvider>
                {/* Before the screens, so that it waits under them. Taken down with the sign-in,
                    and when another team opens. */}
                {inTeam ? <KeptViewKeeper /> : null}
                {inTeam ? <NotNotified /> : null}
                {inTeam ? <TeamGone /> : null}
                <Stack>
                    <Stack.Protected guard={outdated}>
                        <Stack.Screen name="update" options={{ headerShown: false }} />
                    </Stack.Protected>
                    <Stack.Protected guard={!outdated && open !== null && changing}>
                        <Stack.Screen
                            name="changing-team"
                            options={{ headerShown: false, animation: "none" }}
                        />
                    </Stack.Protected>
                    <Stack.Protected guard={inTeam}>
                        {/* The title is what the back button of a screen over the tabs says. */}
                        <Stack.Screen
                            name="(tabs)"
                            options={{ headerShown: false, title: t.back }}
                        />
                        <Stack.Screen
                            name="ask"
                            options={{
                                ...solidBar,
                                title: t.ask.open,
                                headerBackButtonDisplayMode: "minimal",
                            }}
                        />
                        <Stack.Screen
                            name="earlier-questions"
                            options={{ presentation: "modal", title: t.ask.earlier.title }}
                        />
                        <Stack.Screen
                            name="new-chat"
                            options={{ presentation: "modal", title: t.newChat.title }}
                        />
                        <Stack.Screen
                            name="find-groups"
                            options={{ presentation: "modal", title: t.findGroups.title }}
                        />
                        <Stack.Screen
                            name="add-people"
                            options={{ presentation: "modal", title: t.chatPage.add.title }}
                        />
                        <Stack.Screen
                            name="new-milestone"
                            options={{
                                ...sheet,
                                ...sheetBar,
                                sheetAllowedDetents: [1],
                                title: t.tasks.plan.new,
                            }}
                        />
                        <Stack.Screen
                            name="capture"
                            options={{
                                ...sheet,
                                // The keyboard comes up with it.
                                ...sheetBar,
                                headerShadowVisible: false,
                                // Where the keyboard takes it anyway. From the half, a chip tapped
                                // before the keyboard is up leaves the text under the keyboard.
                                sheetInitialDetentIndex: "last",
                                title: t.capture.title,
                            }}
                        />
                        <Stack.Screen
                            name="share"
                            options={{ presentation: "modal", title: t.share.title }}
                        />
                        <Stack.Screen
                            name="move-folder"
                            options={{ ...sheet, sheetAllowedDetents: upFrom(0.6), title: "" }}
                        />
                        <Stack.Screen
                            name="move-note"
                            options={{ ...sheet, sheetAllowedDetents: upFrom(0.6), title: "" }}
                        />
                        <Stack.Screen
                            name="remind"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.7),
                                title: t.remind.title,
                            }}
                        />
                        <Stack.Screen
                            name="status"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.7),
                                title: t.status.title,
                            }}
                        />
                        <Stack.Screen
                            name="edit-profile"
                            options={{ presentation: "modal", title: t.editProfile.title }}
                        />
                        <Stack.Screen
                            name="edit-team"
                            options={{ presentation: "modal", title: t.team.editTitle }}
                        />
                        <Stack.Screen
                            name="edit-group"
                            options={{ presentation: "modal", title: t.chatPage.manage.title }}
                        />
                        <Stack.Screen
                            name="edit-project"
                            options={{ presentation: "modal", title: t.project.manage.title }}
                        />
                        <Stack.Screen
                            name="delete-group"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                sheetAllowedDetents: upFrom(0.7),
                                title: t.chatPage.manage.delete.open,
                                headerShown: false,
                            }}
                        />
                        <Stack.Screen
                            name="invite"
                            options={{ presentation: "modal", title: t.invite.title }}
                        />
                        <Stack.Screen
                            name="todo"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.6),
                                title: t.todos.title,
                            }}
                        />
                        <Stack.Screen
                            name="todo-tags"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.6),
                                title: t.todoSetup.tags.title,
                            }}
                        />
                        <Stack.Screen
                            name="todo-repeats"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.6),
                                title: t.todoSetup.repeats.title,
                            }}
                        />
                        <Stack.Screen
                            name="todo-tag"
                            options={{ presentation: "modal", title: t.todoSetup.tags.new }}
                        />
                        <Stack.Screen
                            name="todo-repeat"
                            options={{ presentation: "modal", title: t.todoSetup.repeats.new }}
                        />
                        <Stack.Screen
                            name="task-repeat"
                            options={{ presentation: "modal", title: t.taskRepeat.name }}
                        />
                        <Stack.Screen
                            name="new-todo"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                // As high as the field and its choices, above the keyboard.
                                sheetAllowedDetents: "fitToContents",
                                headerShown: false,
                                title: t.todos.add,
                            }}
                        />
                        {/* One of a list: a status, a priority, a person. */}
                        <Stack.Screen name="pick" options={{ ...sheet, title: "" }} />
                        <Stack.Screen
                            name="day"
                            options={{ ...sheet, sheetAllowedDetents: upFrom(0.7), title: "" }}
                        />
                        {/* What an answer of a tidy report's line chooses in. */}
                        <Stack.Screen name="tidy-place" options={{ ...sheet, title: "" }} />
                        <Stack.Screen name="tidy-same" options={{ ...sheet, title: "" }} />
                        {/* What a row leads to, for who cannot hold it. */}
                        <Stack.Screen name="peek" options={{ ...sheet, ...solidBar, title: "" }} />
                        <Stack.Screen
                            name="emoji"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                sheetAllowedDetents: upFrom(0.6),
                                title: t.emoji.title,
                                headerShown: false,
                            }}
                        />
                        <Stack.Screen
                            name="reactions"
                            options={{ ...sheet, ...sheetBar, title: t.reactions.title }}
                        />
                        <Stack.Screen
                            name="history"
                            options={{ ...sheet, ...sheetBar, title: t.tasks.history }}
                        />
                        <Stack.Screen
                            name="gif"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                sheetAllowedDetents: upFrom(0.6),
                                title: t.gif.title,
                                headerShown: false,
                            }}
                        />
                        {/* Report and block. Nothing opens them while the server has them off. */}
                        <Stack.Screen
                            name="report"
                            options={{
                                ...sheet,
                                ...sheetBar,
                                sheetAllowedDetents: [1],
                                title: t.safety.report.message,
                            }}
                        />
                        <Stack.Screen
                            name="block"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                sheetAllowedDetents: upFrom(0.65),
                                title: t.safety.block.action,
                                headerShown: false,
                            }}
                        />
                        <Stack.Screen
                            name="blocked"
                            options={{
                                ...solidBar,
                                presentation: "modal",
                                title: t.safety.people.title,
                            }}
                        />
                        {/* Huddles. Nothing opens them while the server has them off. */}
                        <Stack.Screen
                            name="huddle"
                            options={{
                                ...sheet,
                                presentation: "formSheet",
                                // As high as the picture and its buttons.
                                sheetAllowedDetents: "fitToContents",
                                title: t.huddle.preview.startTitle,
                                headerShown: false,
                            }}
                        />
                        <Stack.Screen
                            name="call"
                            options={{
                                presentation: "fullScreenModal",
                                title: t.huddle.openCall,
                                headerShown: false,
                            }}
                        />
                        <Stack.Screen
                            name="call-people"
                            options={{ ...sheet, ...sheetBar, title: t.huddle.invite.title }}
                        />
                        <Stack.Screen
                            name="call-things"
                            options={{ ...sheet, ...sheetBar, title: t.huddle.things.title }}
                        />
                        <Stack.Screen
                            name="huddle-settings"
                            options={{ ...sheet, ...sheetBar, title: t.huddle.settings.title }}
                        />
                        <Stack.Screen
                            name="notification-sound"
                            options={{
                                ...sheet,
                                sheetAllowedDetents: upFrom(0.7),
                                title: t.sound.title,
                            }}
                        />
                        <Stack.Screen
                            name="account"
                            options={{
                                ...sheet,
                                // Half high, "Settings" was cut through at its edge.
                                sheetAllowedDetents: upFrom(0.75),
                                title: t.account.open,
                            }}
                        />
                        <Stack.Screen
                            name="join-team"
                            options={{
                                ...solidBar,
                                presentation: "modal",
                                title: t.joinTeam.title,
                            }}
                        />
                        <Stack.Screen
                            name="settings"
                            options={{ ...solidBar, presentation: "modal", title: "" }}
                        />
                    </Stack.Protected>
                    <Stack.Protected guard={!outdated && account !== null && open === null}>
                        <Stack.Screen name="welcome" options={{ headerShown: false }} />
                        <Stack.Screen
                            name="delete-account"
                            options={{
                                ...solidBar,
                                presentation: "modal",
                                title: t.welcome.deleteAccount,
                            }}
                        />
                    </Stack.Protected>
                    <Stack.Protected guard={!outdated && account === null}>
                        <Stack.Screen
                            name="sign-in"
                            options={{ headerShown: false, title: t.signIn.submit }}
                        />
                        <Stack.Screen
                            name="two-step"
                            options={{ ...solidBar, title: t.twoStep.title }}
                        />
                    </Stack.Protected>
                </Stack>
                {/* Here and not in a screen: a covered one leaves the window, and its page stops. */}
                {open ? <WebPartCheck /> : null}
                {open ? <PictureCheck /> : null}
                {open && !outdated ? <PushHost account={open} /> : null}
                {/* What report and block say afterwards, over whatever screen is up. */}
                {open && !outdated ? <SafetyToast /> : null}
                {/* The call that runs, and who calls. */}
                {inTeam ? <CallMark /> : null}
                {inTeam ? <RingCard /> : null}
                {inTeam ? <KeptPlace placedRef={placedRef} /> : null}
                {inTeam ? <ShareHost /> : null}
                {/* Last: over all of it. */}
                <WorkingHost />
                <AndroidSheet />
            </KeyboardProvider>
        </ThemeProvider>
    );
}

/** Around everything: the screens hold the places that the kept web view is moved to. */
export default function RootLayout() {
    return (
        // Rows can be swiped only inside this.
        <GestureHandlerRootView style={{ flex: 1 }}>
            <PortalProvider>
                <Root />
            </PortalProvider>
        </GestureHandlerRootView>
    );
}
