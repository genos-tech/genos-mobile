import { toItem } from "@shared/inbox-server";
import { readMarkdown } from "@shared/markdown";
import { linkOf, reportOf } from "@shared/report";

import { item } from "./helpers/inbox";

const of = (type: number, itemBody: unknown) => reportOf(toItem(item(1, type, { itemBody }))!);

test("a report's parts, its task lines in their own parts", () => {
    const report = of(10, {
        version: 2,
        title: " Morning  report ",
        text: "2 late",
        sections: [
            {
                heading: "Overdue",
                emoji: "🔥",
                items: [
                    {
                        kind: "task",
                        display_id: "KSK-1",
                        title: "Order paper",
                        status: "WIP",
                        due_date: "2026-12-20",
                        overdue_days: 3,
                        link: "/workspace/tasks/project/1/task/1",
                    },
                    { text: "Just words" },
                ],
            },
            { heading: "Empty", items: [] },
        ],
    })!;
    expect(report).toMatchObject({ title: "Morning report", summary: "2 late" });
    expect(report.sections).toHaveLength(1);
    expect(report.sections[0]!.emoji).toBe("🔥");
    expect(report.sections[0]!.lines[0]).toMatchObject({
        text: "KSK-1 · Order paper",
        link: { app: { screen: "task", id: "1" } },
        task: { status: "WIP", due: "2026-12-20", late: true },
    });
    expect(report.sections[0]!.lines[1]).toEqual({ text: "Just words", link: null, task: null });
});

test("an old digest keeps its Markdown, and other rows are not reports", () => {
    expect(of(6, { title: "Digest", text: "**Two** things\n\n- one" })).toMatchObject({
        kind: "digest",
        markdown: "**Two** things\n\n- one",
    });
    expect(of(9, { title: "x", text: "y" })).toBeNull();
    expect(of(10, null)).toMatchObject({ title: "", sections: [] });
});

test("nothing that sells a plan is shown, and a task may still say such words", () => {
    const sells = "You've run out of AI credits. Upgrade your plan to keep going.";
    const report = of(10, {
        title: "Report",
        text: sells,
        sections: [
            {
                heading: "A",
                items: [{ text: sells }, { kind: "task", title: "Upgrade your plan page" }],
            },
        ],
    })!;
    expect(report.summary).toBe("");
    expect(report.sections[0]!.lines).toHaveLength(1);
});

test.each([
    ["/workspace/tasks/project/1/task/5", true],
    ["https://example.com/a", true],
    ["http://example.com/a", false],
    ["https://someone@example.com", false],
    ["javascript:alert(1)", false],
    ["/workspace/../settings", false],
    ["/workspace/%2e%2e/x", false],
    ["//example.com", false],
    ["/media/x", false],
])("where a line may lead: %s", (address, leads) => {
    expect(linkOf(address) !== null).toBe(leads);
});

test("a digest's Markdown links only where a report may lead", () => {
    const text = [
        "[plain](http://example.com) <http://example.com/b> http://example.com/c",
        "[mail](mailto:a@example.com) <a@example.com> [ok](https://example.com)",
    ].join("\n");
    const blocks = readMarkdown(text, { opens: (href) => linkOf(href) !== null });
    const links = blocks.flatMap((block) =>
        block.kind === "text" ? block.content.flatMap((run) => (run.href ? [run.href] : [])) : []
    );
    expect(links).toEqual(["https://example.com"]);
});
