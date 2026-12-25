/**
 * An invented picture and an invented file for the pictures of the simulator check. They take the
 * same way as real ones, only that they come from here instead of a server. In the bundle under the
 * same condition as `test-chats.ts`.
 */
import { File, Paths } from "expo-file-system";

import type { Downloader } from "@shared/files";
import type { Outgoing } from "@shared/outgoing";

const CONTENT: Record<string, string> = {
    // Two invented people and a group, for the places that show pictures.
    "test-person-a.png":
        "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAABQ0lEQVR42u3awQ3CMBBE0amEOzVQ" +
        "DhKVUggtUAAS9xBQ4njH7PpLv4J3s3d0vT3pR4IAIIAAAggggAACiAACCCCAAAIIIIAIoHRAr8d9" +
        "EUArKN+aDmg7zXAmpaAZyKRcOn4jpdMxGymjjtNISXVsRsqr4zECaChQtI7BCKBxQB6daCOABgE5" +
        "dUKNAAIIIIAAAggggAACCCDeYgCVAuI/CCD+pAHiLsZlldv8FLd51h0mJhZm0y/MGqRYua5gMQNm" +
        "Jw0QQARQIqDT+bJoaqBPji0VB2pDGY6ldDRmJiWlsTEpNY2BSQVoQplUSSfCSJVoIphUUqejkarq" +
        "9DJSYZ0uRqqtc9xI5XUOGgEUA5RL54iRJtFpNtI8Om1GAHUFyq7TYARQP6AaOnuNAALIA1RJZ5cR" +
        "QAAZgOrpbDcCCCCAAALoj4HeVXV5hG1v8jQAAAAASUVORK5CYII=",
    "test-person-b.png":
        "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAABJklEQVR42u3auxFCMQxEUdVIRB2E" +
        "1EVp5EvOb5g3WNLK944qOJktxf1yYr5MQAAQQAABBBBAAAHEAAQQQAABBBBAADEA2QHdruenAegN" +
        "yqfZDuh3mnKmsKApZAovnXyjsNNJNgpHnUyjMNVJMwpfnRwjgEqBVuskGAFUB5Sjs9oIoCKgTJ2l" +
        "RgABBBBAAAEEEEAAAQQQbzGARgHxHwQQf9IAsRdjs8pufovdPNcdSUxcmG1/YXZAiivXN1icAXMn" +
        "DRBADEBGQHppayAdajiQ/tooIC3LHkgpWQIpPRsgldYdSA1qCqRm9QJSy7oAqXH1QGpfJZBMqgGS" +
        "VQA1A5JheUCyLQNI5gFUCqQRAVQEpEEBBFA3II0LIID6AGloAAEEEEAAmQM9AOkNJM1NbF20AAAA" +
        "AElFTkSuQmCC",
    "test-project.png":
        "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAAAuklEQVR42u3buQ3AIBBFQZpw6pwa" +
        "6D9zEa6BkADRAQmHLDzSq2DC/dpQnkudAgJAgAABAgQIECABAgQIECBAgAAJ0KeA7pgWBQgQIECA" +
        "5gG9uU4JECBAgAABAgQIECBAgAABAgQIECBAgAABAgQIECBAgKrp2TYPCBAgQIAAAQIECNCAoFcE" +
        "QIAAAQIECBAgQIAAAQIECBAgQGcBrbslbnMEBAgQIEC/BTogQIAAAQIECBAgQAIECND+Gjx+Kg/L" +
        "scDSAAAAAElFTkSuQmCC",
    "test-group.png":
        "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAABUUlEQVR42u3ZwQ3CMAxG4X8JGIAZ" +
        "mIcbEzFTb0yEhMStQqQ0bZImTvykN8F3sGRbj+lNKwkCgAACCCCAAAIIIAIIIIAAAgigRr2epzmA" +
        "ll3CXAOt05Ri0vA6mUbyoJNj5AgozUh+dFwA5eikGQEEEECHGgEEEEAAMaQBsmMEkPtdjGWVcwcH" +
        "M1NMfDXeHO35iwEEEEAAkRegy3SbA+gvTSkmDa+TaaThaTKZ5IQmmUnedPYayRvNXib5pNnOJOc6" +
        "UaPDgc7365xBmiiTKrj8ZJBmhUnVXBKk6uuERqrvskWqFU3IpIYui1IWaL6TBZewLoEquBiUklka" +
        "I1Iy7tKcSV24NJRSXy71pdSpSzWpcYAOkhoQqKzUyEBFpFwA5TA5AkqT8gi0S8o10BYpgCJSAEWk" +
        "AIoEEEAAAQQQQAABBBABBBBAAAEEEEAAEUAAAQSQkT639wL6+C4C5gAAAABJRU5ErkJggg==",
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
    const content = CONTENT[url.split("/").pop() ?? ""];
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
