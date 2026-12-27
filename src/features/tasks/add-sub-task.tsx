import * as Crypto from "expo-crypto";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, TextInput, View } from "react-native";

import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, spacing, type } from "@/theme";

import { useShowField } from "./field-in-view";

/** A line under the sub-tasks that becomes the field for the title of one more. */
export function AddSubTask({
    label,
    canAdd,
    onAdd,
    link = false,
}: {
    /** A milestone has tasks, a task has sub-tasks. */
    label: string;
    /** Says why and answers false when nothing can be added now. */
    canAdd: () => boolean;
    /** Rejects when it was not added. `id` stays the same for the same words. */
    onAdd: (title: string, id: string) => Promise<void>;
    /** The line is for the address of a web page. */
    link?: boolean;
}) {
    const t = useMessages();
    /** What is in the field, or null while there is only the line. */
    const [text, setText] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    /** The same words sent again make no second task. */
    const sent = useRef<{ title: string; id: string } | null>(null);
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    const showField = useShowField();
    const open = () => {
        if (canAdd()) setText("");
    };
    useTestPress(link ? "task-add-link" : "task-add", open);

    const add = async () => {
        const title = (text ?? "").replace(/\s+/g, " ").trim();
        if (!title || busy || !canAdd()) return;
        if (sent.current?.title !== title) sent.current = { title, id: Crypto.randomUUID() };
        setBusy(true);
        try {
            await onAdd(title, sent.current.id);
            sent.current = null;
            setText("");
            // The new one stands above it, and moved it down.
            showField(field.current);
        } catch {
            // The words stay. Why was said already.
        } finally {
            setBusy(false);
        }
    };

    const row = {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        minHeight: MIN_TOUCH,
        paddingHorizontal: spacing.md,
    } as const;

    if (text === null) {
        return (
            <Press
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={open}
                style={row}
            >
                <LineSymbol name="plus" tintColor={colors.accentText} size={15} />
                <ThemedText style={{ flexShrink: 1, color: colors.accentText }}>
                    {label}
                </ThemedText>
            </Press>
        );
    }
    return (
        <View style={row}>
            <LineSymbol name="plus" tintColor={colors.textTertiary} size={15} />
            <TextInput
                ref={field}
                onFocus={() => showField(field.current)}
                accessibilityLabel={label}
                placeholder={link ? "https://" : t.tasks.newTitle}
                {...(link && {
                    keyboardType: "url" as const,
                    autoCapitalize: "none" as const,
                    autoCorrect: false,
                })}
                placeholderTextColor={colors.textTertiary}
                autoFocus
                returnKeyType="done"
                // The keyboard stays for the next one.
                submitBehavior="submit"
                maxLength={link ? 2000 : 255}
                editable={!busy}
                value={text}
                onChangeText={setText}
                onSubmitEditing={() => (text.trim() ? void add() : setText(null))}
                onBlur={() => {
                    if (!text.trim()) setText(null);
                }}
                selectionColor={colors.accent}
                style={[type.body.style, { flex: 1, minHeight: MIN_TOUCH }]}
            />
            {busy ? <ActivityIndicator size="small" color={colors.textSecondary} /> : null}
        </View>
    );
}
