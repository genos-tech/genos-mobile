/**
 * The sound of notifications on this phone: the Genos sounds, and iOS's own. A tap plays one and
 * keeps it.
 */
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, ScrollView, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { Card, ChoiceRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { phone } from "@/platform/push";
import { pushSound, SOUNDS, SYSTEM_SOUND, useChosenSound } from "@/platform/push-sound";
import { useSize } from "@/platform/size";
import { markScreenOpened } from "@/platform/simulator-check";
import { useTestPress } from "@/platform/test-press";
import { spacing } from "@/theme";

/** Whether iOS shows no notification of Genos, also after a return from the system's Settings. */
function useDenied(): boolean {
    const [denied, setDenied] = useState(false);
    useEffect(() => {
        let current = true;
        const ask = () =>
            void phone
                .permission()
                .then((permission) => {
                    if (current) setDenied(permission === "denied");
                })
                .catch(() => {});
        ask();
        const back = AppState.addEventListener("change", (state) => {
            if (state === "active") ask();
        });
        return () => {
            current = false;
            back.remove();
        };
    }, []);
    return denied;
}

export function SoundScreen() {
    const t = useMessages().sound;
    const insets = useSafeAreaInsets();
    const chosen = useChosenSound();
    const denied = useDenied();

    const choose = (id: string) => {
        if (!pushSound.choose(id)) return haptics.error();
        haptics.selection();
        pushSound.play(id);
    };
    const list = useRef<ScrollViewInstance>(null);
    const size = useSize(() => markScreenOpened("notification-sound"), list);
    useTestPress("sound-choose", () => choose("genos-wood"));
    useTestPress("sound-end", () => list.current?.scrollToEnd({ animated: false }));
    const row = ({ id, name }: { id: string; name: string }, index: number) => (
        <ChoiceRow
            key={id}
            first={index === 0}
            title={name}
            chosen={chosen === id}
            onPress={() => choose(id)}
        />
    );
    return (
        <ScrollView
            {...size}
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={{
                gap: spacing.lg,
                padding: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
            }}
        >
            {denied ? (
                <>
                    <ThemedText style={{ paddingHorizontal: ROW_START }}>{t.off}</ThemedText>
                    <Button title={t.settings} onPress={() => void Linking.openSettings()} />
                </>
            ) : null}
            <Card>{SOUNDS.map(row)}</Card>
            <Card>{row({ id: SYSTEM_SOUND, name: t.system }, 0)}</Card>
            <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                {t.silent}
            </ThemedText>
        </ScrollView>
    );
}
