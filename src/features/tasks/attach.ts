/**
 * A file for a task. The app's own transfer part sends one field only, and a task's route asks for
 * more, so this goes as a form of the system's.
 */
import { session } from "@/features/session/session";
import { servers } from "@/platform/servers";
import { ApiError } from "@shared/api";
import type { Picked } from "@shared/outgoing";

const send = (url: string, access: string, form: FormData) =>
    new Promise<number>((done) => {
        const request = new XMLHttpRequest();
        request.open("POST", url);
        request.setRequestHeader("Accept", "application/json");
        request.setRequestHeader("Authorization", `Bearer ${access}`);
        request.onload = () => done(request.status);
        request.onerror = () => done(0);
        request.send(form);
    });

export async function attachToTask(taskId: string, { uri, name, mime }: Picked): Promise<void> {
    let access = await session.accessToken();
    for (let attempt = 0; ; attempt += 1) {
        if (!servers.api || !access) throw new ApiError("offline", undefined, false, true);
        const form = new FormData();
        form.append("task", taskId);
        // A new one: the server numbers it.
        form.append("attachment_id", "-1");
        form.append("attached_type", mime || "application/octet-stream");
        form.append("attached_file", { uri, name, type: mime } as unknown as Blob);
        const status = await send(`${servers.api}/api/v2/task/attachment/`, access, form);
        if (status >= 200 && status < 300) return;
        if (status === 401 && attempt === 0) {
            access = await session.accessToken({ refused: access });
            continue;
        }
        if (!status) throw new ApiError("offline");
        throw new ApiError(status < 500 ? "rejected" : "server", status);
    }
}
