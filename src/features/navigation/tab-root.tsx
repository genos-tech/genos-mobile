import { Stack, useRouter } from "expo-router";
import type { ReactNode } from "react";

import { useCapture } from "@/features/capture/use-capture";
import { TeamAccountButton } from "@/features/teams/account-button";
import { useTeams } from "@/features/teams/use-teams";
import { useMessages } from "@/i18n";
import { hasTabBarAccessory } from "@/platform/system";
import { format } from "@shared/format";

/** What the header of every tab's first screen has. The chats also have "New chat". */
export function TabToolbar({
    compose,
    menu,
}: {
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
            {/* Where the system has no line above the tab bar, its two buttons are here. */}
            {hasTabBarAccessory && !compose && !menu ? null : (
                <Stack.Toolbar placement="right">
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
                </Stack.Toolbar>
            )}
        </>
    );
}
