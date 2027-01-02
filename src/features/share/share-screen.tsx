import { Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, FlatList, View } from "react-native";

import { Avatar } from "@/components/avatar";
import { Heading } from "@/components/heading";
import { LineSymbol } from "@/components/line-symbol";
import { EmptyPlace, Message } from "@/components/message-view";
import { ChoiceRow } from "@/features/chats/colleagues";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useChats, useOnline } from "@/features/chats/use-chats";
import { useDataState } from "@/features/data/data";
import { chatPicture } from "@/features/pictures/use-picture";
import { useSessionState } from "@/features/session/session";
import { isChanging } from "@/features/teams/change-team";
import { useTeams } from "@/features/teams/use-teams";
import { useMessages } from "@/i18n";
import { log } from "@/platform/log";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, radius, spacing } from "@/theme";
import { chatName, partnerId } from "@shared/chat-row";
import { type Chat, ChatKind } from "@shared/chats";
import { format } from "@shared/format";
import { plain } from "@shared/search";

import { drop, hasShared, look, putIntoChat, putIntoTask, useShared, type Waiting } from "./share";
import { SharePreview } from "./share-preview";

const PICTURE = 40;
const NO_CHATS: Chat[] = [];
const keyOf = (chat: Chat) => chat.id;

/** Where to with what another app shared: a chat, whose field it goes into, or a new task. */
export function ShareScreen({ onReady }: { onReady?: () => void }) {
    const t = useMessages();
    const words = t.share;
    const router = useRouter();
    const state = useDataState();
    const data = state.status === "ready" ? state.data : null;
    const session = useSessionState();
    const userId = session.status === "signed-in" ? session.account.userId : "";
    const { teams, open: team } = useTeams();
    const { list } = useChats();
    const online = useOnline();
    const next = useShared();
    const [query, setQuery] = useState("");
    /** The one that is on its way, and where: a chat's id, or "task". It stays in view meanwhile. */
    const [going, setGoing] = useState<{ one: Waiting; to: string } | null>(null);
    const chosen = useRef(false);
    const one = going?.one ?? next;

    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);
    const latest = useRef(one);
    useEffect(() => {
        latest.current = one;
    }, [one]);
    useEffect(
        () => () => {
            // Pulled down. While another team opens it only waits for that.
            if (latest.current && !chosen.current && !isChanging()) drop(latest.current);
        },
        []
    );

    const ready = list?.status === "ready";
    useEffect(() => {
        if (ready) onReady?.();
    }, [ready, onReady]);

    const chats = list?.chats ?? NO_CHATS;
    const named = useMemo(
        () => chats.map((chat) => ({ chat, name: chatName(chat, userId, t.chats.row) })),
        [chats, userId, t]
    );
    const wanted = plain(query.trim());
    const shown = wanted ? named.filter(({ name }) => plain(name).includes(wanted)) : named;

    async function go(to: string, bring: (one: Waiting) => Promise<void>, path: string) {
        if (!one || chosen.current) return;
        chosen.current = true;
        setGoing({ one, to });
        try {
            await bring(one);
        } catch (error) {
            log.error("share.not_kept", { name: (error as Error).name });
            Alert.alert(t.file.add.notAdded.title, t.file.add.notAdded.body);
        }
        // Gone meanwhile, with the team it was in: then this is not the place to leave.
        if (!here.current) return;
        router.dismiss();
        // Not twice, when it is what was open under this.
        router.navigate(path as "/capture");
    }
    async function toTask() {
        if (data) await go("task", (it) => putIntoTask(data, it, words.link), "/capture");
    }
    useTestPress("share-task", data && ready && one ? toTask : null);

    async function close() {
        if (chosen.current) return;
        if (!one) return router.back();
        // Still in view while the sheet closes.
        setGoing({ one, to: "nowhere" });
        drop(one);
        // What was shared before it comes next, if anything still waits.
        await look().catch(() => {});
        if (!here.current) return;
        if (hasShared()) setGoing(null);
        else router.back();
    }

    return (
        <>
            <Stack.Screen
                options={{
                    title:
                        team && teams && teams.length > 1
                            ? format(words.titleIn, { team: team.name })
                            : words.title,
                    // On its way it cannot be taken back: the chat or the task opens in a moment.
                    gestureEnabled: going === null,
                }}
            />
            <Stack.SearchBar
                placeholder={words.search}
                placement="stacked"
                hideWhenScrolling={false}
                autoCapitalize="none"
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                onCancelButtonPress={() => setQuery("")}
            />
            <Stack.Toolbar placement="left">
                <Stack.Toolbar.Button
                    icon="xmark"
                    accessibilityLabel={t.newChat.close}
                    onPress={() => void close()}
                />
            </Stack.Toolbar>
            <FlatList
                data={one ? shown.map(({ chat }) => chat) : NO_CHATS}
                keyExtractor={keyOf}
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                style={{ backgroundColor: colors.background }}
                ListHeaderComponent={
                    one && !wanted ? (
                        <View>
                            <SharePreview shared={one.shared} />
                            <ChoiceRow
                                spoken={words.newTask}
                                picture={<TaskSign />}
                                title={words.newTask}
                                busy={going?.to === "task"}
                                disabled={!data || going !== null}
                                onPress={() => void toTask()}
                                end={null}
                            />
                            {/* The row above is no chat: where the chats start is said. */}
                            {shown.length ? <Heading text={t.tabs.chats} count={0} /> : null}
                        </View>
                    ) : undefined
                }
                renderItem={({ item }) => {
                    const name = chatName(item, userId, t.chats.row);
                    const partner = partnerId(item);
                    return (
                        <ChoiceRow
                            spoken={name}
                            picture={
                                <Avatar
                                    name={name}
                                    kind={KINDS[item.kind] ?? "group"}
                                    size={PICTURE}
                                    online={partner !== null && online.has(partner)}
                                    {...chatPicture(item)}
                                />
                            }
                            title={name}
                            busy={going?.to === item.id}
                            disabled={!data || going !== null}
                            onPress={() => {
                                if (!data) return;
                                const { refs } = t.chats.row;
                                void go(
                                    item.id,
                                    (shared) => putIntoChat(data, shared, item.id, refs),
                                    `/chat/${item.id}`
                                );
                            }}
                            end={null}
                        />
                    );
                }}
                ListEmptyComponent={
                    !one ? (
                        <EmptyPlace>
                            <Message
                                icon="square.and.arrow.down"
                                title={words.gone.title}
                                body={words.gone.body}
                            />
                        </EmptyPlace>
                    ) : !ready ? (
                        <ListSkeleton />
                    ) : wanted ? (
                        <EmptyPlace>
                            <Message title={words.noMatch} />
                        </EmptyPlace>
                    ) : undefined
                }
            />
        </>
    );
}

const KINDS: Record<number, "person" | "project"> = {
    [ChatKind.direct]: "person",
    [ChatKind.project]: "project",
};

function TaskSign() {
    return (
        <View
            style={{
                width: PICTURE,
                height: PICTURE,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.accentSubtle,
                marginVertical: spacing.xs,
            }}
        >
            <LineSymbol name={icons.task} tintColor={colors.accentText} size={20} />
        </View>
    );
}
