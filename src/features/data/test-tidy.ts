/**
 * The server of a tidy report's answers, for the pictures of the simulator check. Like the
 * invented chats, it is never part of a release: `scripts/check-bundle.mjs` proves it.
 */
import { Settings } from "react-native";

import { type Api, ApiError } from "@shared/api";

/** "test-tidy-" marks it for the bundle check. */
const TEST_TIDY = "test-tidy-";

const side = (id: number, title: string, owner: string) => ({
    task_id: id,
    display_id: `KSK-${id}`,
    title,
    owner,
    status: "Open",
    comments: 2,
    sub_tasks: id === 198 ? 1 : 0,
});

/** For the tidy report's pictures: every press goes through, as with the server's switch on. */
export function testTidyApi(): Api | null {
    if (Settings.get("genosTestPath") !== "/genos-report/test-inbox-16") return null;
    const answer = async <T>(value: unknown) => value as T;
    return {
        get: <T>(path: string) => {
            if (path === "/api/v2/runtime-config/") return answer<T>({ tidy_report: true });
            if (path.endsWith("/tidy-places/")) {
                return answer<T>({
                    places: [
                        {
                            task_id: 12,
                            display_id: "KSK-12",
                            title: "Opening day",
                            milestone: true,
                        },
                        { task_id: 40, display_id: "KSK-40", title: "Shop front" },
                    ],
                    more: true,
                });
            }
            if (path.includes("/same-as/")) {
                return answer<T>({
                    mode: "mark",
                    why: "",
                    drop: side(198, "Order printer paper", "Ben Okafor"),
                    keep: side(204, "Order paper for the printer", ""),
                    sub_tasks: 1,
                });
            }
            return Promise.reject(new ApiError("not-found", 404));
        },
        post: <T>() => answer<T>({ undo: TEST_TIDY }),
        put: <T>() => answer<T>({ previous: null }),
        delete: async () => {},
    };
}
