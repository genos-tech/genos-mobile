/** Report and block as a server offers it, for the screens' tests. */
import { createSafety } from "@shared/safety";
import type { Api } from "@shared/api";

export async function safetyOf({
    on = true,
    blocked = [] as [string, string][],
    wrong = false,
} = {}) {
    const asked: string[] = [];
    let list = blocked;
    const api = {
        async get(path: string) {
            asked.push(path);
            if (path === "/api/v2/runtime-config/")
                return on ? { report_and_block: true, report_answer_wrong: wrong } : {};
            return { blocks: list.map(([id, name]) => ({ person: { id, name } })) };
        },
        async post(path: string) {
            asked.push(path);
        },
        async delete(path: string) {
            asked.push(path);
            list = list.filter(([id]) => !path.includes(`/${id}/`));
        },
    } as unknown as Api;
    const safety = createSafety({
        store: { mark: async () => null, setMark: async () => {} },
        api,
        userId: "me",
        teamId: "t",
    });
    await safety.refresh();
    return { safety, asked };
}
