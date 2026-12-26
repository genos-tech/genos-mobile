/** The two ways to delete a group, and what each takes. The one that is for good wants its name. */
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { ROW_START } from "@/components/rows";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { Problem } from "@/features/people/problem";
import { useSaving } from "@/features/people/use-my-profile";
import { Card, ChoiceRow } from "@/features/safety/sheet-parts";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { spacing } from "@/theme";
import type { DeleteMode } from "@shared/chat-admin";

import { answerDelete } from "./delete-group";
import { useChatProfile } from "./use-chat-profile";

const MODES: DeleteMode[] = ["soft", "hard"];

export function DeleteGroupScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const words = t.chatPage.manage;
    const said = words.delete;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const state = useDataState();
    const admin = state.status === "ready" ? state.data.chatAdmin : null;
    const { answer } = useChatProfile(id);
    // Once it is deleted the sheet stays as it is until it is gone.
    const [last, setLast] = useState<{ title: string; archived: boolean } | null>(null);
    if (answer && answer !== "gone" && answer.title !== last?.title) setLast(answer);
    // The one that can be taken back comes first each time.
    const [mode, setMode] = useState<DeleteMode>("soft");
    const [typed, setTyped] = useState("");
    const { busy, problem, clear, run } = useSaving({
        title: said.open,
        offline: words.offline,
        failed: said.failed,
        forbidden: words.forbidden,
    });
    useEffect(() => () => answerDelete(null), []);
    useEffect(() => {
        if (last) onReady?.();
    }, [last, onReady]);
    const choose = (next: DeleteMode) => {
        clear();
        setMode(next);
    };
    useTestPress("delete-group-hard", last ? () => choose("hard") : null, () => mode === "hard");

    const close = (how: "deleted" | "archive" | null) => {
        answerDelete(how);
        router.back();
    };
    const named = !!last && typed.trim() === last.title.trim();
    return (
        <KeyboardAwareScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            bottomOffset={spacing.lg}
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: spacing.lg,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
            }}
        >
            <View style={{ gap: spacing.sm, paddingHorizontal: spacing.sm }}>
                <ThemedText variant="title" accessibilityRole="header">
                    {said.title}
                </ThemedText>
                <ThemedText variant="secondary">{said.body}</ThemedText>
            </View>
            <View accessibilityRole="radiogroup" accessibilityLabel={said.title}>
                <Card>
                    {MODES.map((one, index) => (
                        <ChoiceRow
                            key={one}
                            first={index === 0}
                            title={said[one]}
                            hint={one === "soft" ? said.softHint : said.hardHint}
                            chosen={mode === one}
                            disabled={busy}
                            onPress={() => {
                                haptics.selection();
                                choose(one);
                            }}
                        />
                    ))}
                </Card>
            </View>
            {mode === "hard" ? (
                <View style={{ gap: spacing.xs }}>
                    <TextField
                        label={said.confirm}
                        value={typed}
                        editable={!busy}
                        autoCorrect={false}
                        autoCapitalize="none"
                        onChangeText={(text) => {
                            clear();
                            setTyped(text);
                        }}
                    />
                    <ThemedText
                        variant="footnote"
                        selectable
                        style={{ paddingHorizontal: ROW_START }}
                    >
                        {last?.title}
                    </ThemedText>
                </View>
            ) : null}
            <Problem text={problem} />
            <Button
                title={said[mode]}
                variant="destroy"
                busy={busy}
                disabled={!admin || !last || (mode === "hard" && !named)}
                onPress={() =>
                    void run(
                        () => admin!.remove(id, mode),
                        () => {
                            haptics.success();
                            close("deleted");
                        }
                    )
                }
            />
            {last && !last.archived ? (
                <Button
                    title={said.instead}
                    onSheet
                    disabled={busy}
                    onPress={() => close("archive")}
                />
            ) : null}
            <Button title={t.chat.cancel} variant="link" onPress={() => close(null)} />
        </KeyboardAwareScrollView>
    );
}
