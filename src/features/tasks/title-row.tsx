import { SymbolView } from "expo-symbols";
import { useRef, useState } from "react";
import { TextInput, View } from "react-native";

import { Press } from "@/components/press";
import { EmojiText } from "@/features/emoji/emoji-text";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, type, useIconScale } from "@/theme";

/** The title of a task, and the pencil that changes it where it stands. */
export function TitleRow({
    title,
    canEdit,
    onSave,
}: {
    title: string;
    /** Says why and answers false when nothing can be saved now. */
    canEdit: () => boolean;
    /** Rejects when it was not saved: the typed words stay in the field. */
    onSave: (title: string) => Promise<void>;
}) {
    const t = useMessages();
    const scale = useIconScale();
    /** What is in the field, or null while the title is only read. */
    const [text, setText] = useState<string | null>(null);
    /** Return and leaving the field both end it, and only the first counts. */
    const open = useRef(false);
    const edit = () => {
        if (!canEdit()) return;
        open.current = true;
        setText(title);
    };
    useTestPress("task-title", edit);
    const done = () => {
        if (!open.current) return;
        open.current = false;
        const next = (text ?? "").replace(/\s+/g, " ").trim();
        setText(null);
        if (!next || next === title) return;
        onSave(next).catch(() => {
            open.current = true;
            setText(next);
        });
    };

    if (text !== null) {
        return (
            <TextInput
                accessibilityLabel={t.tasks.editTitle}
                autoFocus
                multiline
                submitBehavior="blurAndSubmit"
                returnKeyType="done"
                maxLength={255}
                value={text}
                onChangeText={setText}
                onBlur={done}
                selectionColor={colors.accent}
                // As far as the title it stands for grows.
                maxFontSizeMultiplier={2.5}
                style={[type.title.style, { padding: 0 }]}
            />
        );
    }
    return (
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
            <EmojiText
                variant="title"
                accessibilityRole="header"
                selectable
                text={title}
                style={{ flex: 1 }}
            />
            <Press
                accessibilityRole="button"
                accessibilityLabel={t.tasks.editTitle}
                onPress={edit}
                style={{
                    minWidth: MIN_TOUCH,
                    minHeight: MIN_TOUCH,
                    alignItems: "center",
                    justifyContent: "center",
                    // The first line of the title keeps its place beside it.
                    marginVertical: -6,
                    marginEnd: -10,
                }}
            >
                <SymbolView name="pencil" tintColor={colors.accentText} size={20 * scale} />
            </Press>
        </View>
    );
}
