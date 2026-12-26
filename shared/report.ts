/**
 * What a report of a schedule or an old digest says, read from the body of its inbox row. A
 * report's text is plain; a digest's is Markdown. Its words come from a job that read other
 * people's, so each part is checked here and a link leads only into the app or to https.
 */
import { ItemType, type Item } from "./inbox-server";
import { targetOf, type Target } from "./inbox-row";
import { STATUSES, type Status } from "./task-server";

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row =>
    !!value && typeof value === "object" && !Array.isArray(value);
const rowsOf = (value: unknown, most: number): Row[] =>
    (Array.isArray(value) ? value.slice(0, most) : []).filter(isRow);
const line = (value: unknown, most: number): string =>
    typeof value === "string"
        ? Array.from(value.replace(/\s+/g, " ").trim()).slice(0, most).join("")
        : "";

/** As many as the server keeps. */
const MOST_SECTIONS = 12;
const MOST_LINES = 31;

export type ReportLink = Target | { url: string };

export interface ReportTask {
    displayId: string;
    title: string;
    status: Status | null;
    /** "2026-03-04". */
    due: string | null;
    late: boolean;
    detail: string;
}

export interface ReportLine {
    text: string;
    link: ReportLink | null;
    /** A line about a task says it in parts. */
    task: ReportTask | null;
}

export interface ReportSection {
    heading: string;
    emoji: string;
    lines: ReportLine[];
}

export interface Report {
    kind: "report" | "digest";
    title: string;
    summary: string;
    /** A digest's text, in Markdown. */
    markdown: string;
    sections: ReportSection[];
}

/** The server's sentence for credits that ran out also sells a plan, which the app does not. */
const SELLS = /\bupgrade your plan\b/i;

export function linkOf(value: unknown): ReportLink | null {
    if (typeof value !== "string" || !value || value.length > 500) return null;
    if (/[\u0000-\u0020\u007f\\]/.test(value)) return null;
    if (value.startsWith("/workspace/")) {
        const path = value.split(/[?#]/, 1)[0]!;
        // A dot segment, written or encoded, could leave the app's own pages.
        if (path.split("/").includes("..") || /%(2e|2f|5c)/i.test(path)) return null;
        return targetOf(value);
    }
    return /^https:\/\/[^/?#@]+([/?#]|$)/i.test(value) ? { url: value } : null;
}

function lineOf(row: Row): ReportLine | null {
    const task = row.kind === "task";
    const displayId = task ? line(row.display_id, 24) : "";
    const title = task ? line(row.title, 240) : "";
    const text = line(row.text, 240) || [displayId, title].filter(Boolean).join(" · ");
    if (!text || (!row.kind && SELLS.test(text))) return null;
    const due = task && typeof row.due_date === "string" ? row.due_date : "";
    return {
        text,
        link: linkOf(row.link),
        task:
            task && title
                ? {
                      displayId,
                      title,
                      status: STATUSES.includes(row.status as Status)
                          ? (row.status as Status)
                          : null,
                      due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
                      late: typeof row.overdue_days === "number" && row.overdue_days > 0,
                      detail: line(row.detail, 240),
                  }
                : null,
    };
}

/** Null for a row that is neither. */
export function reportOf({ type, body }: Item): Report | null {
    if (type !== ItemType.report && type !== ItemType.digest) return null;
    const of = isRow(body) ? body : {};
    const title = line(of.title, 200);
    const text = typeof of.text === "string" ? of.text : "";
    if (type === ItemType.digest) {
        return { kind: "digest", title, summary: "", markdown: text, sections: [] };
    }
    const summary = line(text, 280);
    return {
        kind: "report",
        title,
        summary: SELLS.test(summary) ? "" : summary,
        markdown: "",
        sections: rowsOf(of.sections, MOST_SECTIONS).flatMap((section) => {
            const lines = rowsOf(section.items, MOST_LINES)
                .map(lineOf)
                .filter((one): one is ReportLine => one !== null);
            const emoji = typeof section.emoji === "string" ? section.emoji : "";
            return lines.length
                ? [
                      {
                          heading: line(section.heading, 120),
                          // Only a picture, never a word.
                          emoji: /^(\p{Extended_Pictographic}|\u200d|\ufe0f){1,10}$/u.test(emoji)
                              ? emoji
                              : "",
                          lines,
                      },
                  ]
                : [];
        }),
    };
}
