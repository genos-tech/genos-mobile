/** For whom a web view works: it is never used for another person, team or language. */
import { useSessionState } from "@/features/session/session";
import { useLanguage } from "@/i18n";

export function useViewOwner(): string | null {
    const session = useSessionState();
    const language = useLanguage();
    if (session.status !== "signed-in" || !session.account.teamId) return null;
    return `${session.account.userId}:${session.account.teamId}:${language}`;
}
