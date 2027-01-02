import { ThemedText } from "@/components/themed-text";
import { spacing } from "@/theme";

import { useTeams } from "./use-teams";

/**
 * Under the title of every tab's first screen, for a person with several teams: whose chats,
 * tasks and notes these are. The account button in the bar changes the team.
 */
export function TeamName() {
    const { teams, open } = useTeams();
    if (!teams || !open || teams.length < 2) return null;
    return (
        <ThemedText
            variant="footnote"
            numberOfLines={1}
            style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xs }}
        >
            {open.name}
        </ThemedText>
    );
}
