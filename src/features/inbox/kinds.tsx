/** Narrowing the activities to one kind: the button with its menu, and what is on. */
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { Menu } from "@/components/menu";
import { useMessages } from "@/i18n";
import { colors, MIN_TOUCH, radius } from "@/theme";
import type { InboxKind } from "@shared/choices";
import { ACTIVITY_KINDS } from "@shared/inbox";

export const KIND_ICONS = {
    all: "tray",
    mention: "at",
    comment: "bubble.left.and.bubble.right",
    assigned: "person.crop.circle.badge.checkmark",
    reaction: "face.smiling",
} as const;

const SIZE = 34;

export function KindButton({
    value,
    onChange,
}: {
    value: InboxKind;
    onChange: (kind: InboxKind) => void;
}) {
    const { kinds } = useMessages().inbox;
    const on = value !== "all";
    return (
        <Menu
            label={kinds.button}
            value={kinds[value]}
            items={(["all", ...ACTIVITY_KINDS] as const).map((kind) => ({
                title: kinds[kind],
                icon: KIND_ICONS[kind],
                chosen: kind === value,
                run: () => onChange(kind),
            }))}
            testPress="inbox-kinds"
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            {(pressed) => (
                <View
                    style={{
                        width: SIZE,
                        height: SIZE,
                        borderRadius: radius.full,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: on ? colors.accentSubtle : colors.fill,
                        opacity: pressed ? 0.6 : 1,
                    }}
                >
                    <SymbolView
                        name="line.3.horizontal.decrease"
                        tintColor={on ? colors.accentText : colors.text}
                        size={18}
                    />
                </View>
            )}
        </Menu>
    );
}
