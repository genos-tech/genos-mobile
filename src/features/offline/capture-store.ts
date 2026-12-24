/** What was written in quick capture, on the device. */
import type { Captured, CaptureDraft, CaptureStore } from "@shared/capture";

import type { Database, Tx } from "./database";

const DRAFT = "capture.draft";

async function writeDraft(tx: Pick<Tx, "run">, draft: CaptureDraft | null) {
    if (!draft) return tx.run("DELETE FROM mark WHERE key = ?", [DRAFT]);
    await tx.run(
        `INSERT INTO mark (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        [DRAFT, JSON.stringify(draft)]
    );
}

const write = (tx: Pick<Tx, "run">, item: Captured) =>
    tx.run(
        `INSERT INTO capture (id, created, json) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET json = excluded.json`,
        [item.id, item.createdAt, JSON.stringify(item)]
    );

const remove = (tx: Pick<Tx, "run">, id: string) =>
    tx.run("DELETE FROM capture WHERE id = ?", [id]);

export function captureStore(db: Database): Omit<CaptureStore, "mark" | "setMark"> {
    return {
        async captureDraft() {
            const [row] = await db.all<{ value: string }>("SELECT value FROM mark WHERE key = ?", [
                DRAFT,
            ]);
            return row ? (JSON.parse(row.value) as CaptureDraft) : null;
        },

        setCaptureDraft: (draft) => writeDraft(db, draft),

        async captured() {
            const rows = await db.all<{ json: string }>(
                "SELECT json FROM capture ORDER BY created, rowid"
            );
            return rows.map((row) => JSON.parse(row.json) as Captured);
        },

        putCaptured: (item) => write(db, item),

        removeCaptured: (id) => remove(db, id),

        moveCapture: ({ draft, put, remove: gone }) =>
            db.transaction(async (tx) => {
                await writeDraft(tx, draft);
                if (put) await write(tx, put);
                if (gone) await remove(tx, gone);
            }),
    };
}
