/** A file for a task: sent as every file is, by the app's own transfer part. */
import { session } from "@/features/session/session";
import { servers } from "@/platform/servers";
import { upload } from "@/platform/transfer";
import { ApiError } from "@shared/api";
import type { Picked } from "@shared/outgoing";

export async function attachToTask(taskId: string, { uri, name, mime }: Picked): Promise<void> {
    const type = mime || "application/octet-stream";
    let access = await session.accessToken();
    for (let attempt = 0; ; attempt += 1) {
        if (!servers.api || !access) throw new ApiError("offline", undefined, false, true);
        const { status, problem } = await upload({
            url: `${servers.api}/api/v2/task/attachment/`,
            headers: { Accept: "application/json", Authorization: `Bearer ${access}` },
            from: uri,
            name,
            mime: type,
            field: "attached_file",
            // -1 is a new one: the server numbers it.
            fields: { task: taskId, attachment_id: "-1", attached_type: type },
            onProgress: () => {},
        }).answer;
        if (problem === "network") throw new ApiError("offline");
        if (problem) throw new ApiError("server");
        if (status >= 200 && status < 300) return;
        if (status === 401 && attempt === 0) {
            access = await session.accessToken({ refused: access });
            continue;
        }
        throw new ApiError(status < 500 ? "rejected" : "server", status);
    }
}
