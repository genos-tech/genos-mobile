import { useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { Button } from "@/components/button";
import { MessageView } from "@/components/message-view";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";

import { useFoundGroups, useJoining } from "./use-groups";

/** In place of a chat one is not in: a group that can be joined or asked for says so. */
export function NotInChat({ id }: { id: string }) {
    const t = useMessages();
    const words = t.findGroups;
    const router = useRouter();
    const { groups } = useFoundGroups();
    // A new screen in the place of this one: its chat was not there when it opened.
    const { busy, isAsked, enter } = useJoining((chat) => router.replace(`/chat/${chat}`));
    const group = groups?.find((one) => one.id === id);

    if (groups === undefined) {
        return (
            <View accessible accessibilityLabel={t.loading} style={{ padding: spacing.xl }}>
                <ActivityIndicator />
            </View>
        );
    }
    if (!group) {
        return (
            <MessageView
                icon="bubble.left.and.bubble.right"
                title={t.chat.gone.title}
                body={t.chat.gone.body}
            />
        );
    }
    const asked = group.isPrivate && isAsked(id);
    return (
        <MessageView
            icon={group.isPrivate ? "lock" : "person.2"}
            title={group.name}
            body={group.isPrivate ? words.notInPrivate : group.description || words.notIn}
        >
            <Button
                variant="primary"
                title={!group.isPrivate ? words.join : asked ? words.asked : words.ask}
                busy={busy === id}
                disabled={asked}
                onPress={() => enter(group)}
            />
        </MessageView>
    );
}
