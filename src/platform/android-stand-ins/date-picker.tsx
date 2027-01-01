/**
 * The system's date picker for Android, where it is a dialog and not a view in the screen: a
 * button that shows the chosen day (and time) and opens the dialog. `metro.config.js` gives it
 * to the screens, which use the picker the same way on both.
 */
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { dateOf, useTimes } from "@/i18n/time";
import { colors, MIN_TOUCH, radius, spacing } from "@/theme";

import { SymbolView } from "./symbols";

type Chosen = (event: unknown, date: Date) => void;

export default function DateTimePicker({
    value,
    mode = "date",
    minimumDate,
    maximumDate,
    disabled,
    accessibilityLabel,
    testID,
    onChange,
    onValueChange,
}: {
    value: Date;
    mode?: "date" | "datetime" | "time";
    minimumDate?: Date;
    maximumDate?: Date;
    disabled?: boolean;
    accessibilityLabel?: string;
    testID?: string;
    onChange?: (event: unknown, date?: Date) => void;
    onValueChange?: Chosen;
    /** For the iPhone's view; the button here has its own look. */
    display?: string;
    accentColor?: string;
    style?: StyleProp<ViewStyle>;
}) {
    const times = useTimes();
    const day = mode === "time" ? "" : times.date(dateOf(value.getTime()));
    const time = mode === "date" ? "" : times.clock(value.getTime());
    const label = [day, time].filter(Boolean).join(" ");

    const open = (part: "date" | "time", from: Date, chosen: (date: Date) => void) =>
        DateTimePickerAndroid.open({
            value: from,
            mode: part,
            minimumDate: part === "date" ? minimumDate : undefined,
            maximumDate: part === "date" ? maximumDate : undefined,
            onValueChange: (_event: unknown, date: Date) => chosen(date),
        });
    const tell = (date: Date) => (onValueChange ?? onChange)?.({}, date);
    const press = () => {
        if (mode !== "datetime") return open(mode, value, tell);
        open("date", value, (date) => open("time", date, tell));
    };

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ? `${accessibilityLabel}, ${label}` : undefined}
            accessibilityState={{ disabled: !!disabled }}
            disabled={disabled}
            testID={testID}
            onPress={press}
            style={({ pressed }) => ({
                minHeight: MIN_TOUCH,
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.sm,
                alignSelf: "flex-start",
                paddingHorizontal: spacing.md,
                borderRadius: radius.full,
                backgroundColor: pressed ? colors.fill2 : colors.fill,
                opacity: disabled ? 0.5 : 1,
            })}
        >
            <SymbolView name="calendar" size={18} tintColor={colors.accentText} />
            <ThemedText style={{ flexShrink: 1 }}>{label}</ThemedText>
        </Pressable>
    );
}
