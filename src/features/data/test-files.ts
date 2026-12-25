/**
 * An invented picture and an invented file for the pictures of the simulator check. They take the
 * same way as real ones, only that they come from here instead of a server. In the bundle under the
 * same condition as `test-chats.ts`.
 */
import { File, Paths } from "expo-file-system";

import type { Downloader } from "@shared/files";
import type { Outgoing } from "@shared/outgoing";

const CONTENT: Record<string, string> = {
    // Two emoji of the invented team.
    "test-emoji-party.png":
        "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAA2klEQVR42u2aMQ6AIAxFvYSbg5P3P4gn" +
        "ctFN42AE+uGXT5swou8lCqVlmiKeOPb5TBldQruTsYLTRNDgzURqg1cVaQ0PlWDBQyTY8CYJL/BFEt7g" +
        "syW6FvAKnyzRtYB3+F+J3Aety3aPlnPh8LkglrmfElb4VBDLXF0BxOfTWuAlUbISsP8BswBzFYIJuNkP" +
        "QiAEQmAgAdQmRN2NrS+n50KlKUGVNAKdTpQM2KGGIUE9kVkl3J2La4PrVyWiMhf1UdEK9bgNDokWk0ST" +
        "T6LNKtPolrlqIHPZgx0XbNqPpnAYFJ8AAAAASUVORK5CYII=",
    "test-emoji-genos.png":
        "iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAYAAABXAvmHAAAApklEQVR42u2Z2w2AIBAEqcvabNkaNP6a" +
        "EKMex6y3m/BJmCE8LtCa08+6bPvZpOFlJaQFrvBSEj14GQlpgTt4vIQFFOCxEhawwEO4aIFQyTcwWX1C" +
        "wWc1afhfSEgvI/l9MOQUQsFTJVLuAxQ8RWJarYMBzxbBVp/46rT07KcKSO8Bn0AWqHyRfYGQFMA9u5QR" +
        "wD4ARw6KFMD/5IwcJE0gs1hsjuPUyAH6XkdUmZ7xFgAAAABJRU5ErkJggg==",
    // Two small screens on a table.
    "test-chat-kiosks.png":
        "iVBORw0KGgoAAAANSUhEUgAAAsQAAAG8BAMAAAAr4q6BAAAAFVBMVEX7+PDm3M3JtJi5r6IuXn3FVmsr" +
        "MDbGoZXcAAADl0lEQVR42u3csXGDQBBAUSLnTlTABcSacQMEKsCJC5AC+i9BqcceGDiEdg/er2DvzUJw" +
        "YtR9auc6BIgRCzFixEKMWIgRIxZixIiFGLEQI0YsxIgRCzFiIUaMWIgRIxZixEKMGLEQI0YsxIiFGDFi" +
        "IUaMWIgRCzFixEKMGPFkl/H9tTpVHfEY0r3JqeqILzGHGVucqo446izzp8k5VSVx2FlmH8qcU9URx63L" +
        "3MLknApxVuLAs8w8kzmnqiOOXJfphck5FWLEpyUOPcvkay/nVIgRI0aMGDFixIgRI0bcAHH3xj4WE6ea" +
        "CjFixIgRI0aMGDFixIgRI0aMGDFixIgRI0aMGDFixIgRI0Z8NuLbtoZ9iG+7NSBGjBgxYsSIESNGjBgx" +
        "YsSIESNGjBgxYsSIESNGjBgxYj/y+44CMWLEiBEjRowYMWLEiBEj3nxHMSBGjBgxYsSI44i/duuKGDFi" +
        "xIgRI0aMGDFixIgRI0aM2E0bYsSIEfuRHzFixIgRI0aMGHFTxC+/kUCMGDFixIgRI0aMGDFixIgRIz4M" +
        "cYavOw5+04YYMWLEiBEjRowYMWLEiBEjRuxrIMSIESNGjBgxYsSIESNGjPhkdxRXxIgRI0aMGDFixIgR" +
        "I0aMGDFixG7aECNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgx" +
        "YsQriX9263sDcYapECNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNG" +
        "jBgxYsSIESNGjBgxYsSIESNGjBgx4hpif5aAGDFixIgRI0aMGDFixIgRI0aMGDFixIgRI0aMGDFixIgR" +
        "Iz45cUj3pqZCjBgxYsSIESNGjBgxYsSIESNGjBgxYsSIESNGjLiKuCwr9jCPpqb6E2LEiBEjRowYMWLE" +
        "iBEjRowYMWLEv+pDD9PWVIgRn5a45HzpNfAqXk7cp1yXPv8SI05EXHI+kfnfEyuI+5Tr0qdf4hXEYadp" +
        "capK4pLzgUz+mlhHHLIxrU5VSfyyjX+UmEKmQowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLE" +
        "iBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowYMWLEiBEjRowY8SGIhRgxYiFGjFiIEQsxYsRC" +
        "jBixECMWYsSIhRgxYiFGLMSIEQsxYsRCjFj/egLVJEdXqfCq7gAAAABJRU5ErkJggg==",
    // One page with opening hours.
    "test-chat-hours.pdf":
        "JVBERi0xLjQKMSAwIG9iago8PC9UeXBlL0NhdGFsb2cvUGFnZXMgMiAwIFI+PgplbmRvYmoKMiAwIG9i" +
        "ago8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PgplbmRvYmoKMyAwIG9iago8PC9UeXBl" +
        "L1BhZ2UvUGFyZW50IDIgMCBSL01lZGlhQm94WzAgMCA0MjAgNTk1XS9Db250ZW50cyA0IDAgUi9SZXNv" +
        "dXJjZXM8PC9Gb250PDwvRiA1IDAgUj4+Pj4+PgplbmRvYmoKNCAwIG9iago8PC9MZW5ndGggMTY3Pj5z" +
        "dHJlYW0KQlQgL0YgMjggVGYgNDAgNTIwIFRkIChPcGVuaW5nIGhvdXJzKSBUaiAvRiAxNCBUZiAwIC01" +
        "MCBUZCAoTW9uZGF5IHRvIEZyaWRheSAxMDowMCB0byAxODowMCkgVGogMCAtMjYgVGQgKFNhdHVyZGF5" +
        "IDEwOjAwIHRvIDE2OjAwKSBUaiAwIC0yNiBUZCAoQ2xvc2VkIG9uIFN1bmRheSkgVGogRVQKZW5kc3Ry" +
        "ZWFtCmVuZG9iago1IDAgb2JqCjw8L1R5cGUvRm9udC9TdWJ0eXBlL1R5cGUxL0Jhc2VGb250L0hlbHZl" +
        "dGljYT4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMDkgMDAwMDAg" +
        "biAKMDAwMDAwMDA1NCAwMDAwMCBuIAowMDAwMDAwMTA1IDAwMDAwIG4gCjAwMDAwMDAyMTYgMDAwMDAg" +
        "biAKMDAwMDAwMDQzMSAwMDAwMCBuIAp0cmFpbGVyPDwvU2l6ZSA2L1Jvb3QgMSAwIFI+PgpzdGFydHhy" +
        "ZWYKNDk0CiUlRU9GCg==",
};

const download: Downloader = ({ url, to }) => {
    // A picture that is drawn small is asked for with "?w=800" behind its name.
    const content = CONTENT[url.split("?")[0]!.split("/").pop() ?? ""];
    if (content) new File(to).writeSync(content, { encoding: "base64" });
    return {
        answer: Promise.resolve({ status: content ? 200 : 404, problem: "" }),
        cancel: () => {},
    };
};

export const TEST_FILES = {
    base: "https://files.example.test",
    token: async () => "test",
    download,
};

/** Chosen for the third chat, and not sent. */
export async function chooseTestFiles(outgoing: Outgoing): Promise<void> {
    const key = "test-chat-3";
    if (outgoing.chosen(key).length) return;
    const copy = (name: string) => {
        const file = new File(Paths.cache, name);
        file.writeSync(CONTENT[name]!, { encoding: "base64" });
        return file.uri;
    };
    await outgoing.add(key, [
        { uri: copy("test-chat-kiosks.png"), name: "kiosk-versions.png", mime: "image/png" },
        { uri: copy("test-chat-hours.pdf"), name: "opening-hours.pdf", mime: "application/pdf" },
    ]);
}
