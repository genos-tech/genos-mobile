import { useIsFocused, useRouter } from "expo-router";
import type { ComponentProps } from "react";

import { Avatar } from "@/components/avatar";
import { Press } from "@/components/press";
import { openData } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { useTestPress } from "@/platform/test-press";
import { MIN_TOUCH } from "@/theme";
import type { Team } from "@shared/teams";

import { changeTeam } from "./change-team";
import { useChooseTeam } from "./choose-team";
import { markOf } from "./use-teams";

/** As large as the bar's own round buttons take it. */
const MARK = 30;
const CHANGE = "change";

/**
 * The Account button of a person with several teams: the team that is open, on every tab. Held
 * down it opens the list of them, which Account has too.
 */
export function TeamAccountButton({ team, teams }: { team: Team; teams: Team[] }) {
    const t = useMessages();
    const router = useRouter();
    const choose = useChooseTeam();
    // The other tabs have this button too.
    const focused = useIsFocused();
    const next = teams.find((one) => one.id !== team.id)?.id;
    const data = openData();
    useTestPress("teams", focused ? choose : null);
    useTestPress(
        "changing-team",
        focused && next && data ? () => void changeTeam(data.teams, next) : null
    );
    useTestPress(
        "change-team",
        focused && next && data ? () => changeTeam(data.teams, next) : null
    );
    const spoken: Pick<
        ComponentProps<typeof Press>,
        "accessibilityActions" | "onAccessibilityAction"
    > = {
        accessibilityActions: [{ name: CHANGE, label: t.teams.change }],
        onAccessibilityAction: ({ nativeEvent }) => {
            if (nativeEvent.actionName === CHANGE) choose?.();
        },
    };
    return (
        <Press
            {...spoken}
            accessibilityRole="button"
            accessibilityLabel={`${t.account.open}, ${team.name}`}
            onPress={() => router.push("/account")}
            onLongPress={() => {
                haptics.caught();
                choose?.();
            }}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <Avatar {...markOf(team, teams)} size={MARK} />
        </Press>
    );
}
