/** A tag: its name and its color. New, or one there is, which can also be deleted. */
import { Stack, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { SheetClose } from "@/components/sheet-close";
import { TextField } from "@/components/text-field";
import { ROW_START } from "@/components/rows";
import { ThemedText } from "@/components/themed-text";
import { EditForm } from "@/features/people/edit-form";
import { useSaving } from "@/features/people/use-my-profile";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { colors, MIN_TOUCH, radius, spacing, TICK, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { NEW_TAG_COLOR, TAG_PALETTE } from "@shared/tag-palette";
import { TAG_NAME_LENGTH, textColorOn } from "@shared/todo-server";

import { NotLoaded } from "./not-loaded";
import { TodoTagChip } from "./tag-chip";
import { useTodoActions, useTodos } from "./use-todos";

/** `forTodo`: a new one is put on this to-do. */
export function TagScreen({ id, forTodo }: { id: number | null; forTodo: string | null }) {
    const t = useMessages();
    const words = t.todoSetup.tags;
    const router = useRouter();
    const todos = useTodoActions();
    const { tags, status } = useTodos(false);
    const tag = tags.find((one) => one.id === id);
    /** What was set here. What was not touched follows what the server has. */
    const [written, setWritten] = useState<{ name?: string; color?: string }>({});
    /** Deleted here: the screen keeps what it shows while it goes. */
    const [closing, setClosing] = useState(false);
    const [last, setLast] = useState(tag);
    if (tag && tag !== last) setLast(tag);
    const was = tag ?? (closing ? last : undefined);
    const { busy, problem, say, clear, run } = useSaving({
        title: id === null ? words.new : words.edit,
        offline: t.todoSetup.offline,
        failed: t.todoSetup.failed,
    });

    if (id !== null && !was) {
        return (
            <>
                <SheetClose />
                {status === "ready" ? (
                    <Message icon="tag" title={words.gone} />
                ) : (
                    <NotLoaded status={status} />
                )}
            </>
        );
    }

    const name = written.name ?? was?.name ?? "";
    const color = written.color ?? (was ? was.color : NEW_TAG_COLOR);
    const wanted = name.trim();
    const change = {
        ...(wanted !== was?.name && { name: wanted }),
        ...(color !== was?.color && { color }),
    };
    const changed = was ? Object.keys(change).length > 0 : wanted !== "";
    const set = (next: { name?: string; color?: string }) => {
        clear();
        setWritten((before) => ({ ...before, ...next }));
    };

    const save = () => {
        if (tags.some((one) => one.id !== id && one.name === wanted)) return say(words.taken);
        void run(
            async () => {
                const saved = await todos!.saveTag(id, was ? change : { name: wanted, color });
                if (forTodo) await todos!.edit(forTodo, { tagId: saved.id });
            },
            () => {
                haptics.success();
                router.back();
            }
        );
    };
    const remove = () =>
        Alert.alert(format(words.deleteTitle, { name: was!.name }), words.deleteBody, [
            { text: t.notes.folder.cancel, style: "cancel" },
            {
                text: t.capture.delete,
                style: "destructive",
                onPress: () => {
                    setClosing(true);
                    void run(
                        () => todos!.removeTag(id!),
                        () => {
                            haptics.success();
                            router.back();
                        }
                    );
                },
            },
        ]);

    // One that was picked somewhere else stays offered.
    const offered: (readonly [keyof typeof t.todoSetup.colors, string])[] = [
        ...(was?.color && !TAG_PALETTE.some(([, value]) => value === was.color.toLowerCase())
            ? [["own", was.color] as const]
            : []),
        ...TAG_PALETTE,
    ];
    return (
        <>
            <Stack.Screen options={{ title: id === null ? words.new : words.edit }} />
            <EditForm
                screen="todo-tag"
                changed={changed}
                ready={!!todos && wanted !== ""}
                busy={busy}
                problem={problem}
                save={id === null ? words.create : undefined}
                onSave={save}
            >
                <TextField
                    label={words.name}
                    value={name}
                    maxLength={TAG_NAME_LENGTH}
                    autoFocus={id === null}
                    returnKeyType="done"
                    editable={!busy}
                    onChangeText={(next) => set({ name: next })}
                />
                <View style={{ gap: spacing.xs }}>
                    <View
                        style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            columnGap: spacing.md,
                            rowGap: spacing.xs,
                            paddingHorizontal: ROW_START,
                        }}
                    >
                        <ThemedText variant="secondary">{words.color}</ThemedText>
                        {/* As it will be seen on the to-dos. The field has said its name. */}
                        {wanted ? (
                            <View accessibilityElementsHidden style={{ flexShrink: 1 }}>
                                <TodoTagChip tag={{ name: wanted, color }} oneLine />
                            </View>
                        ) : null}
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
                        {offered.map(([key, value]) => (
                            <Swatch
                                key={key}
                                name={t.todoSetup.colors[key]}
                                color={value}
                                chosen={value.toLowerCase() === color.toLowerCase()}
                                disabled={busy}
                                onPress={() => {
                                    haptics.selection();
                                    set({ color: value });
                                }}
                            />
                        ))}
                    </View>
                </View>
                {id === null ? null : (
                    <Button
                        variant="danger"
                        title={words.delete}
                        disabled={busy}
                        onPress={remove}
                    />
                )}
            </EditForm>
        </>
    );
}

function Swatch({
    name,
    color,
    chosen,
    disabled,
    onPress,
}: {
    name: string;
    color: string;
    chosen: boolean;
    disabled: boolean;
    onPress: () => void;
}) {
    const scale = useIconScale();
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ selected: chosen, checked: chosen, disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: radius.full,
                borderWidth: 2,
                borderColor: chosen ? colors.text : "transparent",
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <View
                style={{
                    width: 32,
                    height: 32,
                    borderRadius: radius.full,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: color,
                    // A pale one is still seen on a pale ground, a dark one on a dark ground.
                    borderWidth: 1,
                    borderColor: colors.separator,
                }}
            >
                {chosen ? (
                    <SymbolView
                        name="checkmark"
                        weight="bold"
                        tintColor={TICK[textColorOn(color)]}
                        size={Math.min(16 * scale, 22)}
                    />
                ) : null}
            </View>
        </Pressable>
    );
}
