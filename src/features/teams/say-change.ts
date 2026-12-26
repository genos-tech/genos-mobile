import { Alert } from "react-native";

import { getMessages } from "@/i18n";
import { format } from "@shared/format";
import type { MyTeams } from "@shared/my-teams";

import { changeTeam, type Changed } from "./change-team";

/** Changes the team, and says so when it did not work. */
export async function changeOrSay(teams: MyTeams, id: string, name: string): Promise<Changed> {
    const result = await changeTeam(teams, id);
    if (result === "offline" || result === "gone" || result === "failed") {
        const t = getMessages();
        const title = name ? format(t.teams.notOpened, { team: name }) : t.teams.otherNotOpened;
        Alert.alert(title, t.teams.why[result], [{ text: t.chat.close }]);
    }
    return result;
}
