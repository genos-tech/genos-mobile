/**
 * Under the person's own message that asks an AI app: where the ask stands, what came of it, and
 * on a tap their actions.
 */
import { useEffect, useSyncExternalStore } from "react";
import { Alert, AppState, View } from "react-native";

import { Menu } from "@/components/menu";
import { ThemedText } from "@/components/themed-text";
import type { Data } from "@/features/data/data";
import { useDataState } from "@/features/data/data";
import { AskLine } from "@/features/tasks/ask-line";
import { ASK_ICONS } from "@/features/tasks/use-comment-actions";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { spacing } from "@/theme";
import { type AskAction, askActions } from "@shared/ai-asks";
import { asksAi } from "@shared/chat-asks";

const REFRESH_MS = 60_000;
const STATES = {
    waiting: "stateWaiting",
    seen: "stateSeen",
    done: "stateDone",
    closed: "stateClosed",
} as const;

interface Props {
    channelId: string;
    messageId: string;
    /** Changes when the message is edited. */
    version: string;
}

function Line({ data, channelId, messageId, version }: Props & { data: Data }) {
    const words = useMessages().tasks.aiAsk;
    const store = data.chatAsks;
    const ask = useSyncExternalStore(store.subscribe, () =>
        store.get(channelId).byMessage.get(messageId)
    );
    const open = ask?.state === "waiting" || ask?.state === "seen";
    useEffect(() => {
        void store.load(channelId);
    }, [store, channelId, messageId, version]);
    useEffect(() => {
        const back = AppState.addEventListener("change", (state) => {
            if (state === "active") void store.load(channelId);
        });
        const timer = open ? setInterval(() => void store.load(channelId), REFRESH_MS) : null;
        return () => {
            back.remove();
            if (timer) clearInterval(timer);
        };
    }, [store, channelId, open]);
    if (!ask) return null;

    const run = (action: AskAction) => {
        haptics.selection();
        data.chatAsks.act(channelId, ask.id, action).catch(() => Alert.alert(words.failed));
    };
    const items = askActions(ask).map((action) => ({
        title: words[action],
        icon: ASK_ICONS[action],
        run: () => run(action),
    }));
    const shown = (
        <View>
            <AskLine ask={ask} testID={`chat-ask-${ask.id}`} />
            {ask.result ? (
                <ThemedText variant="footnote" style={{ paddingTop: 2 }}>
                    {ask.result}
                </ThemedText>
            ) : null}
        </View>
    );
    if (!items.length) return shown;
    return (
        <Menu
            label={words.actions}
            // The menu is one stop for VoiceOver, so what it covers is said here.
            value={[words[STATES[ask.state]], ask.result].filter(Boolean).join(". ")}
            items={items}
            testPress={ask.state === "done" ? "chat-ask-menu" : undefined}
            style={{ alignSelf: "stretch", minHeight: spacing.xl }}
        >
            {(pressed) => <View style={{ opacity: pressed ? 0.6 : 1 }}>{shown}</View>}
        </Menu>
    );
}

/** A message without the mention costs nothing. */
export function ChatAskLine({ body, ...props }: Props & { body: unknown }) {
    const state = useDataState();
    if (state.status !== "ready" || !asksAi(body)) return null;
    return <Line data={state.data} {...props} />;
}
