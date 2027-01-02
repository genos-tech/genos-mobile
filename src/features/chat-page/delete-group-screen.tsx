/**
 * One question: delete this group for everyone? It can be brought back. Deleting it for good is a
 * small line under it, and wants the group's name.
 */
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
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { spacing } from "@/theme";
import type { DeleteMode } from "@shared/chat-admin";
import { format } from "@shared/format";

import { answerDelete } from "./delete-group";
import { useChatProfile } from "./use-chat-profile";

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
    const [last, setLast] = useState<{ title: string } | null>(null);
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

    const close = (how: "deleted" | null) => {
        answerDelete(how);
        router.back();
    };
    const named = !!last && typed.trim() === last.title.trim();
    const hard = mode === "hard";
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
            <View style={{ gap: spacing.sm, paddingHorizontal: ROW_START }}>
                <ThemedText variant="title" accessibilityRole="header">
                    {last ? format(said.named, { name: last.title.trim() }) : said.title}
                </ThemedText>
                <ThemedText variant="secondary">{hard ? said.hardHint : said.body}</ThemedText>
            </View>
            {hard ? (
                <View>
                    <TextField
                        label={format(said.confirm, { name: last?.title.trim() ?? "" })}
                        value={typed}
                        editable={!busy}
                        autoCorrect={false}
                        autoCapitalize="none"
                        onChangeText={(text) => {
                            clear();
                            setTyped(text);
                        }}
                    />
                </View>
            ) : null}
            <Problem text={problem} />
            <Button
                title={said[mode]}
                variant="destroy"
                busy={busy}
                disabled={!admin || !last || (hard && !named)}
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
            {hard ? (
                <Button
                    title={t.back}
                    variant="link"
                    disabled={busy}
                    onPress={() => choose("soft")}
                />
            ) : (
                <>
                    <Button
                        title={t.chat.cancel}
                        onSheet
                        disabled={busy}
                        onPress={() => close(null)}
                    />
                    <Button
                        title={said.forGood}
                        variant="link"
                        disabled={busy}
                        onPress={() => choose("hard")}
                    />
                </>
            )}
        </KeyboardAwareScrollView>
    );
}
