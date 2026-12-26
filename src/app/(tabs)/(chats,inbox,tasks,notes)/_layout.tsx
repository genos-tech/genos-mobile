import { Stack } from "expo-router";
import { Settings } from "react-native";

import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { edgeBack, solidBar } from "@/theme/navigation";
import { recentOfRoute } from "@shared/recent";

/**
 * One native stack per tab. The chat, task and note screens belong to all of them, so a task
 * opened from the inbox stays in the inbox, and "back" returns to where the person was.
 */
export const unstable_settings = {
    chats: { anchor: "index" },
    inbox: { anchor: "inbox" },
    tasks: { anchor: "tasks" },
    notes: { anchor: "notes" },
};

export default function TabStack({ segment }: { segment: string }) {
    const t = useMessages();
    const tab = segment.replace(/[()]/g, "") as keyof typeof t.tabs;
    const root = tab === "chats" ? "index" : tab;
    const data = useDataState();
    const inbox = data.status === "ready" ? data.data.inbox : null;
    const recent = data.status === "ready" ? data.data.find.recent : null;
    return (
        <Stack
            screenOptions={{ headerBackButtonDisplayMode: "minimal" }}
            // A tap on a row's preview does not press the row: opening it is seeing it.
            screenListeners={({ route }) => ({
                focus: () => {
                    const { peeked } = (route.params ?? {}) as { peeked?: string };
                    if (peeked) inbox?.mark(peeked, true).catch(() => {});
                    // The search lists what was opened lately.
                    const item = recentOfRoute(route.name, route.params);
                    if (item) void recent?.add(item);
                },
            })}
        >
            <Stack.Screen
                name={root}
                options={{ title: t.tabs[tab], headerLargeTitleEnabled: true }}
            />
            <Stack.Screen name="chat/[id]" options={solidBar} />
            <Stack.Screen name="chat/[id]/thread/[root]" options={solidBar} />
            <Stack.Screen name="chat/[id]/profile" />
            <Stack.Screen name="chat/[id]/pinned" options={solidBar} />
            <Stack.Screen name="note/[id]" options={solidBar} />
            <Stack.Screen name="task/[id]" options={edgeBack} />
            <Stack.Screen name="task/[id]/description" options={solidBar} />
            <Stack.Screen name="dashboard" options={solidBar} />
            <Stack.Screen name="project/[id]" options={edgeBack} />
            <Stack.Screen name="project/[id]/board" options={solidBar} />
            <Stack.Screen name="project/[id]/manage" options={solidBar} />
            <Stack.Screen name="project/[id]/profile" />
            <Stack.Screen name="person/[id]" />
            <Stack.Screen name="group/[id]" />
            <Stack.Screen name="genos-report/[id]" />
            <Stack.Screen name="team" />
            <Stack.Screen
                name="calendar"
                options={{ headerLargeTitleEnabled: !!Settings.get("genosProbeBefore") }}
            />
            <Stack.Screen name="event" />
            <Stack.Screen name="search" options={solidBar} />
        </Stack>
    );
}
