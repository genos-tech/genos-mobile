import { SymbolView } from "expo-symbols";
import {
    createContext,
    type RefObject,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react";
import { type HostInstance, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useTestPress } from "@/platform/test-press";
import { colors, MIN_TOUCH, type, useIconScale } from "@/theme";

/** The height of the system's bar under the status bar. */
const BAR = 44;

/** Where the title stands, for the screen to see whether it was scrolled away. */
export const TitlePlace = createContext<RefObject<HostInstance | null> | null>(null);

/** A jump sends one event, before the new place can be measured. */
const SETTLE_MS = 100;

/** Whether the title is under the top bar, which then says it instead. Looked at on each scroll. */
export function useTitleGone() {
    const place = useRef<HostInstance>(null);
    const top = useSafeAreaInsets().top + BAR;
    const [gone, setGone] = useState(false);
    const again = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(again.current), []);
    const look = useCallback(() => {
        const measure = () =>
            place.current?.measureInWindow((_x, y, _width, height) => {
                if (height) setGone(y + height <= top);
            });
        measure();
        clearTimeout(again.current);
        again.current = setTimeout(measure, SETTLE_MS);
    }, [top]);
    return { place, gone, look };
}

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
    const place = useContext(TitlePlace);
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
        <View
            ref={place}
            collapsable={false}
            style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}
        >
            <ThemedText variant="title" accessibilityRole="header" selectable style={{ flex: 1 }}>
                {title}
            </ThemedText>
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
