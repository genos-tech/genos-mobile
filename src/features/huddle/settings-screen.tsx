/**
 * How the person's huddles start on this phone, and whether they are told of others. What iOS does
 * itself during a call is not here: where the sound goes, and how the voice is cleaned.
 */
import { useFocusEffect, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, type ScrollViewInstance, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { MenuRow } from "@/components/menu-row";
import { ROW_START } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { Card, SwitchRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { phoneBackground } from "@/platform/background";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing } from "@/theme";
import type { NoticeKey } from "@shared/huddle-notices";
import { type CameraSide, CAMERAS, QUALITIES } from "@shared/huddle-prefs";

import { BackgroundRow } from "./background-row";
import { openNotices, useCall, useNotices } from "./huddle";
import { saveHuddlePrefs, useHuddlePrefs } from "./prefs";

const CAMERA_ICON: Record<CameraSide, "person.crop.square" | "camera"> = {
    front: "person.crop.square",
    back: "camera",
};

export function HuddleSettingsScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages().huddle.settings;
    const insets = useSafeAreaInsets();
    const prefs = useHuddlePrefs();
    const inCall = useCall() !== null;
    useEffect(() => onReady?.(), [onReady]);
    const list = useRef<ScrollViewInstance>(null);
    useTestPress("huddle-settings-end", () => list.current?.scrollToEnd({ animated: false }));
    /** For the picture of the backgrounds, which are lower than the screen is high. */
    const cameraAt = useRef(0);
    useTestPress("huddle-background", () =>
        list.current?.scrollTo({ y: cameraAt.current, animated: false })
    );
    return (
        <>
            <SheetClose />
            <ScrollView
                ref={list}
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={{
                    gap: spacing.lg,
                    padding: spacing.md,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
                {/* A call that runs stays as it is: its own buttons change it. */}
                {inCall ? <ThemedText variant="secondary">{t.nextTime}</ThemedText> : null}
                <Group title={t.joining}>
                    <Card>
                        <SwitchRow
                            first
                            title={t.joinMicrophone}
                            value={prefs.joinMicrophone}
                            onChange={(joinMicrophone) => saveHuddlePrefs({ joinMicrophone })}
                        />
                        <SwitchRow
                            title={t.joinCamera}
                            value={prefs.joinCamera}
                            onChange={(joinCamera) => saveHuddlePrefs({ joinCamera })}
                        />
                        <SwitchRow
                            title={t.speaker}
                            hint={t.speakerHelp}
                            value={prefs.speaker}
                            onChange={(speaker) => saveHuddlePrefs({ speaker })}
                        />
                        <SwitchRow
                            title={t.preview}
                            hint={t.previewHelp}
                            value={prefs.checkOnJoin}
                            onChange={(checkOnJoin) => saveHuddlePrefs({ checkOnJoin })}
                        />
                    </Card>
                </Group>
                <View onLayout={(e) => (cameraAt.current = e.nativeEvent.layout.y)}>
                    <Group
                        title={t.camera}
                        help={
                            phoneBackground.built
                                ? `${t.qualityHelp} ${t.backgroundHelp}`
                                : t.qualityHelp
                        }
                    >
                        {/* These rows have a margin of their own. */}
                        <View style={{ marginHorizontal: -spacing.md }}>
                            <MenuRow
                                place={{ first: true, last: false }}
                                onSheet
                                name={t.side}
                                value={t.sides[prefs.camera]}
                                items={CAMERAS.map((camera) => ({
                                    title: t.sides[camera],
                                    icon: CAMERA_ICON[camera],
                                    chosen: camera === prefs.camera,
                                    run: () => saveHuddlePrefs({ camera }),
                                }))}
                            />
                            <MenuRow
                                place={{ first: false, last: !phoneBackground.built }}
                                onSheet
                                name={t.quality}
                                value={t.qualities[prefs.quality]}
                                testPress="huddle-quality"
                                items={QUALITIES.map((quality) => ({
                                    title: t.qualities[quality],
                                    chosen: quality === prefs.quality,
                                    run: () => saveHuddlePrefs({ quality }),
                                }))}
                            />
                            {phoneBackground.built ? (
                                <BackgroundRow place={{ first: false, last: true }} />
                            ) : null}
                        </View>
                    </Group>
                </View>
                <NoticesGroup />
            </ScrollView>
        </>
    );
}

/** They count on all devices, so the server keeps them. */
function NoticesGroup() {
    const t = useMessages().huddle.settings;
    const router = useRouter();
    const notices = useNotices();
    const [problem, setProblem] = useState<"load" | "save" | null>(null);
    const load = useCallback(() => {
        setProblem(null);
        void openNotices()
            ?.refresh()
            .then((came) => setProblem(came ? null : "load"));
    }, []);
    // The web may have changed them, and so may the page of the notifications opened from here.
    useFocusEffect(load);

    const change = async (key: NoticeKey, on: boolean) => {
        setProblem(null);
        if (await openNotices()?.set(key, on)) return;
        haptics.error();
        setProblem("save");
        announce(t.notSaved);
    };
    // What is known from before is still shown. Only without it there is nothing to switch.
    const missing = problem === "load" && !notices;
    return (
        <Group title={t.ringing} help={notices && !notices.off ? t.everywhere : undefined}>
            {notices ? (
                <Card>
                    <SwitchRow
                        first
                        title={t.ring}
                        hint={t.ringHelp}
                        value={!notices.off && notices.ring}
                        disabled={notices.off}
                        onChange={(on) => void change("ring", on)}
                    />
                    <SwitchRow
                        title={t.start}
                        value={!notices.off && notices.start}
                        disabled={notices.off}
                        onChange={(on) => void change("start", on)}
                    />
                </Card>
            ) : missing ? null : (
                <ActivityIndicator color={colors.textSecondary} style={{ padding: spacing.md }} />
            )}
            {problem === "save" || missing ? (
                <ThemedText
                    variant="footnote"
                    style={{ color: colors.danger, paddingHorizontal: ROW_START }}
                >
                    {missing ? t.loadFailed : t.notSaved}
                </ThemedText>
            ) : null}
            {missing ? <Button title={t.tryAgain} onPress={load} /> : null}
            {notices?.off ? (
                <>
                    <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                        {t.off}
                    </ThemedText>
                    <Button
                        title={t.notifications}
                        onPress={() => router.push("/settings?tab=notifications")}
                    />
                </>
            ) : null}
        </Group>
    );
}

function Group({ title, help, children }: { title: string; help?: string; children: ReactNode }) {
    return (
        <View style={{ gap: spacing.sm }}>
            <ThemedText
                variant="secondary"
                accessibilityRole="header"
                style={{ paddingHorizontal: ROW_START }}
            >
                {title}
            </ThemedText>
            {children}
            {help ? (
                <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                    {help}
                </ThemedText>
            ) : null}
        </View>
    );
}
