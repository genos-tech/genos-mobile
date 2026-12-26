/** What the screens of report and block do in common. */
import { router } from "expo-router";

import { haptics } from "@/platform/haptics";
import { getMessages } from "@/i18n";
import { format } from "@shared/format";
import type { Person, ReportItem, Safety } from "@shared/safety";

import { showToast } from "./toast";

export interface ReportSubject {
    item: ReportItem;
    title: "message" | "comment" | "person" | "answer";
    /** What is reported, as the person saw it. */
    quote?: { name: string; time: string; text: string };
    /** Offered for blocking. Never with an answer of Genos. */
    person?: Person;
}

let reporting: ReportSubject | null = null;
let blocking: Person | null = null;

/** Kept here and not in the link: it is text that others wrote. */
export function openReport(subject: ReportSubject) {
    reporting = subject;
    router.push("/report");
}

export function openBlock(person: Person) {
    blocking = person;
    router.push("/block");
}

export const toReport = (): ReportSubject | null => reporting;
export const toBlock = (): Person | null => blocking;

/** Undoes a block from the line that told of it, and says how that went. */
export async function undoBlock(safety: Safety, person: Person) {
    const t = getMessages().safety;
    const values = { name: person.name };
    const outcome = await safety.unblock(person.id);
    if (outcome === "done") {
        haptics.success();
        return showToast({ tone: "done", text: format(t.block.unblocked, values) });
    }
    haptics.error();
    showToast({
        tone: "problem",
        text: format(t.block.unblockFailed, values),
        action: { title: t.toast.retry, run: () => void undoBlock(safety, person) },
    });
}

/** After a report that was sent: blocks too, and says what happened. */
export async function afterReport(
    safety: Safety,
    goesTo: "team" | "support",
    block: Person | null
): Promise<void> {
    const t = getMessages().safety;
    haptics.success();
    if (!block) {
        return showToast({
            tone: "done",
            text: goesTo === "support" ? t.report.sentSupport : t.report.sentTeam,
        });
    }
    const outcome = await safety.block(block);
    if (outcome === "done") {
        return showToast({
            tone: "done",
            text: t.toast.reportedAndBlocked,
            action: { title: t.toast.undo, run: () => void undoBlock(safety, block) },
        });
    }
    haptics.error();
    showToast({
        tone: "problem",
        text: format(t.toast.notBlocked, { name: block.name }),
        action: { title: t.toast.retry, run: () => void afterReport(safety, goesTo, block) },
    });
}
