/** Under a comment or a message that asks an AI app: where the ask stands. */
import { SymbolView } from "expo-symbols";
import { View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { useTimes } from "@/i18n/time";
import { useToday } from "@/platform/use-today";
import { colors, spacing, useIconScale } from "@/theme";
import type { AiAsk } from "@shared/ai-asks";
import { format } from "@shared/format";
import { VIA_APP_NAMES } from "@shared/via-app";

const SYMBOLS = {
    waiting: "clock",
    seen: "eye",
    done: "checkmark",
    closed: "checkmark",
} as const;

export function AskLine({ ask, testID }: { ask: Omit<AiAsk, "commentId">; testID: string }) {
    const words = useMessages().tasks.aiAsk;
    const times = useTimes();
    const now = useToday();
    const scale = useIconScale();
    const at = ask.state === "done" ? ask.doneAt : ask.seenAt;
    const time = at === null ? "" : times.moment(at, now);
    const appName = (app: AiAsk["seenApp"]) => (app ? VIA_APP_NAMES[app] : words.anApp);
    const line = {
        waiting: words.waiting,
        seen: format(words.seenBy, { app: appName(ask.seenApp), time }),
        done: ask.doneApp
            ? format(words.doneBy, { app: appName(ask.doneApp), time })
            : format(words.doneByYou, { time }),
        closed: words.closed,
    }[ask.state];
    const state = {
        waiting: words.stateWaiting,
        seen: words.stateSeen,
        done: words.stateDone,
        closed: words.stateClosed,
    }[ask.state];
    return (
        <View
            accessible
            testID={testID}
            style={{ flexDirection: "row", gap: 6, paddingTop: spacing.xs }}
        >
            <SymbolView
                name={ask.mine ? SYMBOLS[ask.state] : "sparkles"}
                tintColor={ask.mine && ask.state === "done" ? colors.ok : colors.textSecondary}
                size={14 * scale}
            />
            <ThemedText variant="footnote" style={{ flexShrink: 1 }}>
                {ask.mine ? line : format(words.teammate, { name: ask.askerName, state })}
            </ThemedText>
        </View>
    );
}
