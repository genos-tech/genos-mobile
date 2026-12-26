import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";

import { useCapture } from "@/features/capture/use-capture";
import { TeamAccountButton } from "@/features/teams/account-button";
import { useTeams } from "@/features/teams/use-teams";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";
import type { Scope } from "@shared/find";
import { format } from "@shared/format";

/** What the header of every tab's first screen has. The chats also have "New chat". */
export function TabToolbar({
    search,
    compose,
    menu,
}: {
    /** What the search begins with when it is opened from this tab. */
    search: Scope;
    compose?: boolean;
    /** More buttons and menus, themselves: the bar does not look inside a component. */
    menu?: ReactNode;
}) {
    const t = useMessages();
    const router = useRouter();
    const { teams, open } = useTeams();
    const toCheck = useCapture()?.items.filter((item) => item.stopped).length ?? 0;
    return (
        <>
            <Stack.Toolbar placement="left">
                {teams && open && teams.length > 1 ? (
                    <Stack.Toolbar.View>
                        <TeamAccountButton team={open} teams={teams} />
                    </Stack.Toolbar.View>
                ) : (
                    <Stack.Toolbar.Button
                        icon="person.crop.circle"
                        accessibilityLabel={t.account.open}
                        onPress={() => router.push("/account")}
                    />
                )}
            </Stack.Toolbar>
            <Stack.Toolbar placement="right">
                {/* Where the system has no line above the tab bar, its two buttons are here. */}
                {hasTabBarAccessory ? null : (
                    <Stack.Toolbar.Button
                        icon={toCheck ? "exclamationmark.circle" : "pencil.line"}
                        accessibilityLabel={
                            toCheck
                                ? `${t.capture.open}, ${format(t.capture.check, { count: toCheck })}`
                                : t.capture.open
                        }
                        onPress={() => router.push("/capture")}
                    />
                )}
                {hasTabBarAccessory ? null : (
                    <Stack.Toolbar.Button
                        icon="sparkles"
                        accessibilityLabel={t.ask.open}
                        onPress={() => router.push("/ask")}
                    />
                )}
                {compose ? (
                    <Stack.Toolbar.Button
                        icon="square.and.pencil"
                        accessibilityLabel={t.newChat.title}
                        onPress={() => router.push("/new-chat")}
                    />
                ) : null}
                {menu}
                {/* The search stands by itself, as the system's own search button does. */}
                <Stack.Toolbar.Spacer width={8} />
                <Stack.Toolbar.Button
                    icon="magnifyingglass"
                    accessibilityLabel={t.find.title}
                    onPress={() => router.push(`/search?scope=${search}`)}
                />
            </Stack.Toolbar>
        </>
    );
}
