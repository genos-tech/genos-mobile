/** A file for a task: sent as every file is, by the app's own transfer part. */
import { session } from "@/features/session/session";
import { servers } from "@/platform/servers";
import { upload } from "@/platform/transfer";
import { ApiError } from "@shared/api";
import { noRoomName } from "@shared/no-room";
import type { Picked } from "@shared/outgoing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(body: string): unknown {
    try {
        return JSON.parse(body);
    } catch {
        // Not from genos-api.
        return null;
    }
}

export async function attachToTask(
    taskId: string,
    { uri, name, mime }: Picked,
    /**
     * The file's own id on this device. Every try for it brings the same one, so one that arrived
     * before a lost answer is not added twice.
     */
    fileId: string
): Promise<void> {
    const type = mime || "application/octet-stream";
    // An id the server would not read is left out: it would refuse the file for it.
    const correlationId = UUID.test(fileId) ? fileId : undefined;
    let access = await session.accessToken();
    for (let attempt = 0; ; attempt += 1) {
        if (!servers.api || !access) throw new ApiError("offline", undefined, false, true);
        const { status, problem, body } = await upload({
            url: `${servers.api}/api/v2/task/attachment/`,
            headers: { Accept: "application/json", Authorization: `Bearer ${access}` },
            from: uri,
            name,
            mime: type,
            field: "attached_file",
            // -1 is a new one: the server numbers it.
            fields: {
                task: taskId,
                attachment_id: "-1",
                attached_type: type,
                ...(correlationId && { correlation_id: correlationId }),
            },
            onProgress: () => {},
        }).answer;
        if (problem === "network") throw new ApiError("offline");
        if (problem) throw new ApiError("server");
        if (status >= 200 && status < 300) return;
        // An earlier try added it, and it was taken off again since: not to be added once more.
        if (status === 410 && correlationId) return;
        if (status === 401 && attempt === 0) {
            access = await session.accessToken({ refused: access });
            continue;
        }
        const room = noRoomName(status, json(body));
        throw new ApiError(
            status < 500 ? "rejected" : "server",
            status,
            false,
            false,
            false,
            room
        );
    }
}
