/** What the answers of a tidy report's line say, in the person's language. */
import type { Messages } from "@/i18n";
import type { Times } from "@/i18n/time";
import { format } from "@shared/format";
import { dayOf } from "@shared/task-list";
import {
    taskName,
    type TidyAsk,
    type TidyDone,
    type TidyLabel,
    type TidyPhase,
} from "@shared/tidy";

type Words = { words: Messages["tidy"]; times: Times; now: number };

export const dayWords = ({ times, now }: Words, day: string): string =>
    times.coming(dayOf(day), now, "inside");

export function labelOf(says: Words, label: TidyLabel): string {
    const w = says.words;
    switch (label.say) {
        case "backTo":
        case "setTo":
        case "keepAs":
            return format(w[label.say], { status: label.status });
        case "putUnder":
            return format(w.putUnder, { place: label.place });
        case "date": {
            const [move, pick] = {
                task: [w.moveTask, w.pickTask],
                start: [w.moveStart, w.pickTask],
                due: [w.moveDue, w.pickDue],
                milestone: [w.moveMilestone, w.pickMilestone],
                other: [w.moveOther, w.pickOther],
            }[label.who];
            return format((label.date ? move : pick)!, {
                task: taskName(label.move, 18),
                date: label.date ? dayWords(says, label.date) : "",
            });
        }
        default:
            return w[label.say];
    }
}

export function askOf(says: Words, ask: TidyAsk): string {
    const w = says.words;
    if (ask.say === "put") return format(w.askPut, { name: ask.owner, place: ask.place });
    if (ask.say === "date") {
        const theirs = format(w.theirs, { task: ask.task, name: ask.owner });
        return ask.date
            ? `${theirs} ${format(w.askDate, { date: dayWords(says, ask.date) })}`
            : theirs;
    }
    const question = format(ask.owner ? w.askTheirStatus : w.askStatus, {
        name: ask.owner,
        status: ask.status,
    });
    return ask.below
        ? `${format(w.askBelow, { n: ask.below, status: ask.status })} ${question}`
        : question;
}

export function doneOf(says: Words, done: TidyDone): string {
    const w = says.words;
    switch (done.kind) {
        case "status":
            return format(w.doneStatus, { status: done.to });
        case "parent":
            return done.place ? format(w.donePut, { place: done.place }) : w.movedNone;
        case "date":
            return format(done.still ? w.dateStill : w.dateDone, {
                task: done.task,
                date: dayWords(says, done.date),
            });
        case "keep":
            return done.remembered ? w.keptNote : w.keptOff;
        case "different":
            return w.notSameDone;
        case "same":
            return done.mode === "mark" ? format(w.marked, { task: done.task }) : w.linked;
    }
}

/** The words of a press that did not go through; "" for any other state. */
export function problemOf(w: Messages["tidy"], phase: TidyPhase | undefined): string {
    const said: Partial<Record<TidyPhase, string>> = {
        changed: w.changed,
        "undo-changed": w.undoChanged,
        archived: w.archived,
        members: w.members,
        "view-only": w.viewOnly,
        gone: w.gone,
        failed: w.failed,
        "undo-failed": w.undoFailed,
    };
    return (phase && said[phase]) || "";
}
