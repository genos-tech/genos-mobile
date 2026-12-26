/** A report as the people who answer it see it, and their answers. */
import { type Api, ApiError } from "./api";

export type ReportKindName =
    | "message"
    | "task_comment"
    | "task_body_comment"
    | "note"
    | "note_comment"
    | "person"
    | "assistant_answer";

export type ReportAnswerName = "kept" | "handled" | "item_deleted";

export interface ReportDetail {
    id: string;
    kind: ReportKindName;
    reason: string;
    team: string;
    /** Answered by Genos support and not by the team's managers. */
    toSupport: boolean;
    /** Nobody in the team answered in time, so support was asked too. */
    escalated: boolean;
    /** Null while nobody has answered. */
    outcome: ReportAnswerName | null;
    createdAt: number;
    answeredBy: string;
    reporter: string;
    reported: string;
    canDelete: boolean;
    note: string;
    /** Null some time after the answer: the words are kept for a while only. */
    copy: {
        text: string;
        /** Of an answer of Genos, when the reporter agreed to send it. */
        question: string;
        chatId: string | null;
        sentAt: number | null;
        files: string[];
    } | null;
}

type Row = Record<string, unknown>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const nameOf = (person: unknown): string => text((person as Row | null)?.name);

function copyOf(value: unknown): ReportDetail["copy"] {
    if (!value || typeof value !== "object") return null;
    const copy = value as Row;
    const words = text(copy.text);
    // A note's title and a profile's lines stand above the text.
    const lines = [
        text(copy.title),
        text(copy.jobTitle),
        text(copy.customStatus),
        words && copy.truncated === true ? `${words}…` : words,
    ];
    const files = Array.isArray(copy.files) ? (copy.files as (Row | null)[]) : [];
    return {
        text: lines.filter(Boolean).join("\n"),
        question: text(copy.question),
        chatId: text(copy.chatId) || null,
        sentAt: Date.parse(text(copy.sentAt)) || null,
        files: files.flatMap((file) => text(file?.name) || []),
    };
}

/** `{report}` as the server answers it. Throws on anything else. */
function detailOf(answer: unknown): ReportDetail {
    const report = (answer as { report?: Row } | null)?.report;
    const item = report?.item as Row | undefined;
    if (!report || typeof report.id !== "string" || typeof item?.kind !== "string") {
        throw new ApiError("server");
    }
    const outcome = text(report.outcome) as ReportAnswerName | "";
    return {
        id: report.id,
        kind: item.kind as ReportKindName,
        reason: text(report.reason),
        team: nameOf(report.team),
        toSupport: report.goesTo === "support",
        escalated: !!report.escalatedAt,
        outcome: report.status === "open" ? null : outcome || "handled",
        createdAt: Date.parse(text(report.createdAt)) || 0,
        answeredBy: nameOf(report.answeredBy),
        reporter: nameOf(report.reporter),
        reported: nameOf(report.reportedPerson),
        canDelete: report.canDeleteItem === true,
        note: text(report.note),
        copy: copyOf(report.copy),
    };
}

/** "stale": somebody else was first, or it cannot be read any more. Read it again. */
export type AnswerOutcome = ReportDetail | "stale" | "offline" | "failed";

export function createReportAnswers(api: Api | null, onError: (error: unknown) => void) {
    const path = (id: string, rest = "") => `/api/v3/reports/${encodeURIComponent(id)}/${rest}`;

    async function send(id: string, rest: string, body: unknown): Promise<AnswerOutcome> {
        if (!api) return "offline";
        try {
            return detailOf(await api.post(path(id, rest), body));
        } catch (error) {
            onError(error);
            if (!(error instanceof ApiError)) return "failed";
            if (error.code === "already_answered" || error.status === 404) return "stale";
            return error.kind === "offline" ? "offline" : "failed";
        }
    }

    return {
        /** "gone": it may not be read any more. */
        async get(id: string): Promise<ReportDetail | "gone" | "failed"> {
            if (!api) return "failed";
            try {
                return detailOf(await api.get(path(id)));
            } catch (error) {
                onError(error);
                return error instanceof ApiError && error.status === 404 ? "gone" : "failed";
            }
        },

        answer: (id: string, outcome: "kept" | "handled") => send(id, "answer/", { outcome }),

        /** Deletes what was reported, which also answers the report. */
        deleteItem: (id: string, tellAuthor: boolean) => send(id, "delete-item/", { tellAuthor }),
    };
}

/** The team should answer within a day of the report. Null once that has passed. */
export function answerDue(report: ReportDetail, now: number): number | null {
    if (report.outcome || report.toSupport || report.escalated) return null;
    const due = report.createdAt + 24 * 60 * 60 * 1000;
    return due > now ? due : null;
}
