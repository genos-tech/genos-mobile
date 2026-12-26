/** Bringing somebody into a group, or into a chat of several people. */
import { useDataState } from "@/features/data/data";
import { AddPeople } from "@/features/people/add-people";
import { useSessionState } from "@/features/session/session";
import { useMessages } from "@/i18n";
import { roomFor } from "@shared/chat-members";
import { profileName } from "@shared/chat-profile";

import { useChatProfile } from "./use-chat-profile";

export function AddPeopleScreen({ id, onReady }: { id: string; onReady?: () => void }) {
    const t = useMessages();
    const session = useSessionState();
    const me = session.status === "signed-in" ? session.account.userId : "";
    const state = useDataState();
    const chatMembers = state.status === "ready" ? state.data.chatMembers : null;
    const { answer, failed, retry } = useChatProfile(id);
    const profile = answer === "gone" ? null : answer;
    return (
        <AddPeople
            members={profile?.members ?? undefined}
            failed={failed || answer === "gone"}
            retry={retry}
            room={profile && roomFor(profile)}
            history={t.chatPage.add.history}
            add={async (people) => {
                if (!profile || !chatMembers) return "refused";
                const name = profileName(profile, me, t.chats.row);
                return chatMembers.add({ id, kind: profile.kind, name }, people);
            }}
            onReady={onReady}
        />
    );
}
