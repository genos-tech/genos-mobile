/** People of the team by name: the one kind of the search that is a person, not a thing of theirs. */
import { FlatList, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { EmptyPlace, Message } from "@/components/message-view";
import { ChoiceRow, useColleagues } from "@/features/chats/colleagues";
import { ListSkeleton } from "@/features/chats/list-skeleton";
import { useOnline } from "@/features/chats/use-chats";
import { openPerson } from "@/features/people/open-person";
import { useOutcome } from "@/features/search/search-results";
import { useMessages } from "@/i18n";
import { spacing } from "@/theme";
import { format } from "@shared/format";
import { findColleagues } from "@shared/start-chat";

const AVATAR = 40;

export function PeopleFound({ query, everywhere }: { query: string; everywhere: () => void }) {
    const t = useMessages();
    const { people, retry } = useColleagues();
    const online = useOnline();
    const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
    const bottom = Math.max(keyboard, useSafeAreaInsets().bottom);
    const found = findColleagues(people ?? [], query);
    const none = format(t.find.noneIn, { query, scope: t.find.scopes.people });
    useOutcome(
        !!people && query !== "",
        false,
        found.length ? format(t.search.found, { count: found.length }) : none
    );
    return (
        <FlatList
            data={found}
            keyExtractor={(person) => person.userId}
            contentInsetAdjustmentBehavior="never"
            automaticallyAdjustsScrollIndicatorInsets={false}
            contentInset={{ bottom }}
            scrollIndicatorInsets={{ bottom }}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
                const there = online.has(item.userId);
                return (
                    <ChoiceRow
                        spoken={[item.name, item.detail, there && t.chats.row.online]
                            .filter(Boolean)
                            .join(". ")}
                        picture={
                            <Avatar
                                name={item.name}
                                size={AVATAR}
                                online={there}
                                userId={item.userId}
                            />
                        }
                        title={item.name}
                        detail={item.detail}
                        end={null}
                        onPress={() => openPerson(item.userId, item.name)}
                    />
                );
            }}
            ListEmptyComponent={
                <EmptyPlace>
                    {people === undefined ? (
                        <ListSkeleton />
                    ) : people === null ? (
                        <Message
                            icon="exclamationmark.circle"
                            title={t.newChat.loadFailed.title}
                            body={t.newChat.loadFailed.body}
                        >
                            <Button title={t.error.retry} onPress={retry} />
                        </Message>
                    ) : query ? (
                        <Message icon="magnifyingglass" title={none}>
                            <Button title={t.find.everywhere} onPress={everywhere} />
                        </Message>
                    ) : (
                        <Message title={t.newChat.alone} />
                    )}
                </EmptyPlace>
            }
            ListFooterComponent={<View style={{ height: spacing.md }} />}
        />
    );
}
