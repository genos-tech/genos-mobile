/** The Inbox tab: what waits and what happened, or the work of the person's AI apps. */
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import { Segments } from "@/components/segments";
import { InboxScreen } from "@/features/inbox/inbox-screen";
import { useInbox } from "@/features/inbox/use-inbox";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";

import { AgentWorkScreen } from "./agent-work-screen";
import { useAgentWork } from "./use-agent-work";

type InboxView = "agents" | "updates";

export function InboxTab({
    onReady,
    onAgentsReady,
}: {
    onReady?: () => void;
    onAgentsReady?: () => void;
}) {
    const t = useMessages().agentWork;
    /** What the person, or a link, chose since the app started. */
    const [picked, choose] = useState<InboxView | null>(null);
    const router = useRouter();
    const { view } = useLocalSearchParams<{ view?: string }>();
    const { agents, state } = useAgentWork();
    const { state: inbox } = useInbox();

    // A link that names a view is taken once, in the drawing, and then let go of: the next one
    // that names the same view works too.
    const [linked, setLinked] = useState<string>();
    if (view !== linked) {
        setLinked(view);
        if (view === "agents" || view === "updates") choose(view);
    }
    useEffect(() => {
        if (view) router.setParams({ view: undefined });
    }, [view, router]);

    // Whether the server has the view at all.
    useFocusEffect(
        useCallback(() => {
            void agents?.check();
        }, [agents])
    );

    if (state?.tab !== "on") return <InboxScreen onReady={onReady} />;

    // As the web: on the view for a person who has connected an AI app.
    const chosen = picked ?? (state.connected ? "agents" : "updates");
    // What waits there and is not on this view, such as a request to join the team.
    const elsewhere =
        inbox?.requests.filter(
            (one) => one.entry.kind !== "question" && !one.waiting && !one.result
        ).length ?? 0;
    const header = (
        <View style={{ flexDirection: "row", paddingHorizontal: spacing.md }}>
            <Segments<InboxView>
                grouped
                value={chosen}
                onChange={choose}
                options={[
                    // First, as on the web.
                    { value: "agents", label: t.tab },
                    {
                        value: "updates",
                        label:
                            chosen === "agents" && elsewhere
                                ? `${t.updates} · ${elsewhere}`
                                : t.updates,
                    },
                ]}
            />
        </View>
    );
    return chosen === "agents" ? (
        <AgentWorkScreen header={header} onReady={onAgentsReady} />
    ) : (
        <InboxScreen header={header} onReady={onReady} />
    );
}
