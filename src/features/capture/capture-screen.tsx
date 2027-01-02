import { Stack, useRouter } from "expo-router";
import type { SymbolViewProps } from "expo-symbols";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useBarRoom } from "@/components/bar-room";
import { Button } from "@/components/button";
import { TakingShape } from "@/components/loading/taking-shape";
import { LineSymbol } from "@/components/line-symbol";
import { Menu, type MenuItem } from "@/components/menu";
import { Message } from "@/components/message-view";
import { SendButton } from "@/components/send-button";
import { Segments } from "@/components/segments";
import { ThemedText } from "@/components/themed-text";
import { useIsOffline } from "@/features/chats/use-chats";
import { retryData, useDataState } from "@/features/data/data";
import { ChosenTray } from "@/features/files/chosen-files";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { markScreenOpened } from "@/platform/simulator-check";
import { hasTabBarAccessory } from "@/platform/system";
import { colors, icons, MIN_TOUCH, spacing, type } from "@/theme";
import {
    type Capture,
    CAPTURE_KINDS,
    type CaptureDraft,
    type CaptureKind,
    type CaptureState,
} from "@shared/capture";
import { titleOf } from "@shared/capture-server";
import { format } from "@shared/format";
import { GENOS_WEB_HOST } from "@shared/links";

import { CaptureChips } from "./capture-chips";
import { SimilarTaskLine } from "./similar-task-line";
import { UndoButton } from "./undo-button";
import { useCapture, useCaptureActions, useNoticeText } from "./use-capture";
import { useSimilarTask } from "./use-similar-task";

const ICONS: Record<CaptureKind, SymbolViewProps["name"]> = {
    todo: "checklist",
    task: icons.task,
    note: "doc.text",
};

const WIDEST = 320;

/** Opened for a to-do: the sheet stays for the next one. */
export interface ForTodo {
    /** The tag the list is narrowed to: what is added belongs to it, or it would not be seen. */
    tagId: number | null;
}

/** Something is written down in a few seconds, and becomes a to-do, a task or a note. */
export function CaptureScreen({ forTodo }: { forTodo?: ForTodo }) {
    const t = useMessages();
    const capture = useCaptureActions();
    const state = useCapture();
    const data = useDataState();
    const failed = data.status === "failed";
    const uriOf = (id: string) => (data.status === "ready" ? data.data.outgoing.uri(id) : null);
    const ready = Boolean(capture && state);
    useEffect(() => {
        if (ready) markScreenOpened("capture");
    }, [ready]);
    return (
        <View style={{ flex: 1 }}>
            {capture && state ? (
                <CaptureSheet capture={capture} state={state} uriOf={uriOf} forTodo={forTodo} />
            ) : failed ? (
                <Message icon="exclamationmark.circle" title={t.error.title}>
                    <Button title={t.error.retry} onPress={retryData} />
                </Message>
            ) : (
                <TakingShape shape="sheet" />
            )}
        </View>
    );
}

/** A message in Genos, and not a page that was shared from another app. */
const isOurs = (address: string) => address.startsWith(`https://${GENOS_WEB_HOST}/`);

type Problem = "failed" | "refused" | "limit" | "notKept" | "noProject";

function CaptureSheet({
    capture,
    state,
    uriOf,
    forTodo,
}: {
    capture: Capture;
    state: CaptureState;
    forTodo?: ForTodo;
    /** Where a file that goes with it is, for its picture. */
    uriOf: (id: string) => string | null;
}) {
    const {
        capture: t,
        share: { newTask },
    } = useMessages();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const room = useBarRoom();
    const noticeText = useNoticeText();
    const field = useRef<ComponentRef<typeof TextInput>>(null);
    const open = useRef(true);
    const busy = useRef(false);
    /** What is on its way: it stays in view until it is clear what became of it. */
    const [sending, setSending] = useState<CaptureDraft | null>(null);
    const [problem, setProblem] = useState<Problem | null>(null);
    const draft = sending ?? state.draft;
    const files = draft.files ?? [];
    const { source } = draft;
    const canSave = !sending && draft.text.trim() !== "";

    /** As it was when the sheet opened: a change of the filter behind it changes nothing. */
    const [asked] = useState(forTodo);
    useEffect(() => {
        open.current = true;
        capture.begin();
        // Files from another app go on a task only.
        if (asked && !capture.get().draft.files?.length) {
            capture
                .change({ kind: "todo", tagId: asked.tagId })
                .catch(() => setProblem("notKept"));
        }
        void capture.refreshProjects();
        return () => {
            open.current = false;
            capture.end();
        };
    }, [capture, asked]);

    const tell = (what: Problem) => {
        setProblem(what);
        haptics.error();
        announce(t[what]);
    };
    const change = (fields: Partial<CaptureDraft>) => {
        setProblem(null);
        capture.change(fields).catch(() => tell("notKept"));
    };
    const save = async () => {
        if (!canSave || busy.current) return;
        if (draft.kind === "task" && !state.project) {
            void capture.refreshProjects();
            return tell("noProject");
        }
        setProblem(null);
        const sent = state.draft;
        setSending(sent);
        busy.current = true;
        let next = false;
        // Where the sheet stays, the next one is typed at once: it does not wait for the server.
        const onKept = () => {
            if (!open.current) return;
            next = true;
            busy.current = false;
            setSending(null);
            // It goes where this one went: the same day, the same tag. Not what was set aside.
            const { text, files: held } = capture.get().draft;
            if (!text.trim() && !held?.length) {
                change({ kind: "todo", day: sent.day, tagId: sent.tagId ?? null });
            }
            field.current?.focus();
        };
        const outcome = await capture
            .save(() => open.current, asked ? onKept : undefined)
            .catch(() => "notKept" as const);
        if (!next) busy.current = false;
        if (!open.current) return;
        if (!next) setSending(null);
        if (outcome !== "saved" && outcome !== "kept") return tell(outcome);
        if (outcome === "saved") haptics.success();
        const { notice } = capture.get();
        if (notice) announce(noticeText(notice));
        // Where there is no line above the tab bar, this sheet says what happened. So it does when it
        // stays for the next to-do.
        if (hasTabBarAccessory && !asked) router.back();
        else field.current?.focus();
    };

    return (
        <KeyboardAvoidingView
            behavior="padding"
            automaticOffset
            keyboardVerticalOffset={spacing.sm - insets.bottom}
            style={{ flex: 1 }}
        >
            <Stack.Screen
                options={{
                    // In the bar, so that the field starts high above the keyboard.
                    // Files that were shared from another app go on a task only: nothing to choose.
                    title: files.length ? newTask : t.title,
                    headerTitle: files.length
                        ? undefined
                        : () => (
                              <View style={{ width: Math.min(room, WIDEST) }}>
                                  <Segments
                                      options={CAPTURE_KINDS.map((kind) => ({
                                          value: kind,
                                          label: t.kinds[kind],
                                          icon: ICONS[kind],
                                      }))}
                                      value={draft.kind}
                                      onChange={(kind) => {
                                          if (sending) return;
                                          haptics.selection();
                                          change({ kind });
                                      }}
                                  />
                              </View>
                          ),
                }}
            />
            <TextInput
                ref={field}
                value={draft.text}
                onChangeText={(text) => {
                    // The answer may come while the field still shows what was sent.
                    if (!sending) change({ text });
                }}
                // Not `editable`: the keyboard would go and come back.
                autoFocus
                multiline
                // A note has lines. In a list the key saves, and a longer text can be pasted.
                returnKeyType={draft.kind === "note" ? "default" : asked ? "next" : "done"}
                submitBehavior={draft.kind === "note" ? "newline" : "submit"}
                onSubmitEditing={() => void save()}
                accessibilityLabel={t.title}
                placeholder={draft.kind === "task" ? t.placeholderTask : t.placeholder}
                placeholderTextColor={colors.textTertiary}
                selectionColor={colors.accent}
                style={[
                    type.title3.style,
                    {
                        flex: 1,
                        fontWeight: "400",
                        paddingHorizontal: 20,
                        paddingTop: spacing.md,
                        textAlignVertical: "top",
                        writingDirection: "auto",
                        color: sending ? colors.textSecondary : colors.text,
                    },
                ]}
            />
            <View style={{ gap: 10, paddingTop: 10, paddingBottom: insets.bottom + spacing.xs }}>
                {files.length ? (
                    <ChosenTray
                        chosen={{
                            files,
                            arriving: 0,
                            remove: (id) =>
                                sending || change({ files: files.filter((one) => one.id !== id) }),
                        }}
                        uriOf={uriOf}
                        start={spacing.md}
                    />
                ) : null}
                {source ? (
                    <Line icon="link" text={isOurs(source.href) ? t.source : source.href} />
                ) : null}
                <Slot
                    stays={!!asked}
                    capture={capture}
                    state={state}
                    problem={problem}
                    writing={!sending && draft.kind === "task" ? titleOf(draft.text) : null}
                />
                {draft.kind === "note" ? null : (
                    <View style={{ paddingHorizontal: 20 }}>
                        <Line
                            icon={draft.kind === "task" ? "person.2" : "lock"}
                            text={t.seenBy[draft.kind]}
                        />
                    </View>
                )}
                <View style={{ flexDirection: "row", alignItems: "flex-end", gap: spacing.sm }}>
                    <View style={{ flex: 1 }}>
                        <CaptureChips
                            capture={capture}
                            draft={draft}
                            project={state.project}
                            offeredTag={asked?.tagId ?? null}
                            disabled={!!sending}
                            onChange={change}
                        />
                    </View>
                    <SendButton
                        label={sending ? t.saving : problem ? t.sendAgain : t.save}
                        icon={problem && canSave ? "arrow.clockwise" : "arrow.up"}
                        ready={canSave}
                        busy={!!sending}
                        onSheet
                        onPress={() => void save()}
                        style={{ marginEnd: spacing.md }}
                    />
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

/** One line over the chips, for the one thing that matters most at the moment. */
function Slot({
    capture,
    state,
    problem,
    writing,
    stays,
}: {
    /** The sheet stays open after saving, and says itself what happened. */
    stays: boolean;
    capture: Capture;
    state: CaptureState;
    problem: Problem | null;
    /** The title of the task in the field. Null for anything else. */
    writing: string | null;
}) {
    const t = useMessages().capture;
    const offline = useIsOffline();
    const noticeText = useNoticeText();
    const { notice, items } = state;
    const similar = useSimilarTask(state.project?.id ?? null, offline ? null : writing);

    if (problem) {
        return <Line icon="exclamationmark.circle.fill" danger text={t[problem]} />;
    }
    if (notice && (stays || !hasTabBarAccessory)) {
        return (
            <Line
                icon={notice.kind === "saved" ? "checkmark.circle" : "clock"}
                text={noticeText(notice)}
                action={
                    notice.canUndo ? { title: t.undo, run: () => void capture.undo() } : undefined
                }
            />
        );
    }
    const stopped = items.find((item) => item.stopped);
    if (stopped) {
        const text = format(t.refusedItem, { title: titleOf(stopped.text) });
        return (
            <Line
                icon="exclamationmark.circle.fill"
                danger
                text={text}
                choices={[
                    {
                        title: t.sendAgain,
                        icon: "arrow.clockwise",
                        run: () => void capture.retry(stopped.id),
                    },
                    {
                        title: t.edit,
                        icon: "pencil",
                        run: () => void capture.edit(stopped.id),
                    },
                    {
                        title: t.delete,
                        icon: "trash",
                        destructive: true,
                        run: () => void capture.discard(stopped.id),
                    },
                ]}
            />
        );
    }
    if (offline) return <Line icon="wifi.slash" text={t.offline} />;
    return similar ? <SimilarTaskLine key={similar.id} task={similar} /> : null;
}

function Line({
    icon,
    text,
    danger = false,
    choices,
    action,
}: {
    icon: SymbolViewProps["name"];
    text: string;
    danger?: boolean;
    /** What can be done about it: the whole line opens them. */
    choices?: MenuItem[];
    action?: { title: string; run: () => void };
}) {
    const color = danger ? colors.danger : colors.textSecondary;
    const line = (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: choices || action ? MIN_TOUCH : undefined,
            }}
        >
            <LineSymbol name={icon} tintColor={color} size={16} />
            <ThemedText
                variant="footnote"
                numberOfLines={3}
                style={{ flexShrink: 1, fontWeight: "500", color }}
            >
                {text}
            </ThemedText>
            {choices ? (
                <LineSymbol name="chevron.up.chevron.down" tintColor={color} size={11} />
            ) : null}
        </View>
    );
    return (
        <View
            style={{
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                paddingHorizontal: 20,
            }}
        >
            {choices ? (
                <Menu label={text} items={choices} style={{ flex: 1 }}>
                    {(pressed) => <View style={{ opacity: pressed ? 0.6 : 1 }}>{line}</View>}
                </Menu>
            ) : (
                <View
                    accessible
                    accessibilityRole="text"
                    accessibilityLiveRegion="polite"
                    style={{ flex: 1 }}
                >
                    {line}
                </View>
            )}
            {action ? <UndoButton title={action.title} onPress={action.run} /> : null}
        </View>
    );
}
