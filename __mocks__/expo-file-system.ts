/** The device's files, in a folder of this test run. As much of the library as the app uses. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const device = fs.mkdtempSync(path.join(os.tmpdir(), "genos-device-"));
process.on("exit", () => fs.rmSync(device, { recursive: true, force: true }));

export const Paths = { cache: path.join(device, "cache"), document: path.join(device, "doc") };
export const FileMode = { ReadOnly: "r" };

type Part = string | Entry;
const local = (part: Part) =>
    typeof part !== "string" ? part.path : part.startsWith("file:") ? fileURLToPath(part) : part;

class Entry {
    path: string;
    constructor(...parts: Part[]) {
        this.path = path.join(...parts.map(local));
    }
    get uri() {
        return pathToFileURL(this.path).href;
    }
    get name() {
        return path.basename(this.path);
    }
    get exists() {
        return fs.existsSync(this.path);
    }
    delete() {
        fs.rmSync(this.path, { recursive: true });
    }
    moveSync(to: Entry) {
        const place = to instanceof Directory ? path.join(to.path, this.name) : to.path;
        fs.renameSync(this.path, place);
        this.path = place;
    }
}

export class File extends Entry {
    get size() {
        return fs.statSync(this.path).size;
    }
    async text() {
        return fs.readFileSync(this.path, "utf8");
    }
    writeSync(content: string | Uint8Array, options?: { encoding?: "base64" }) {
        fs.writeFileSync(
            this.path,
            typeof content === "string" ? Buffer.from(content, options?.encoding) : content
        );
    }
    async text() {
        return fs.readFileSync(this.path, "utf8");
    }
    rename(name: string) {
        const to = path.join(path.dirname(this.path), name);
        fs.renameSync(this.path, to);
        this.path = to;
    }
    copySync(to: Entry) {
        fs.copyFileSync(this.path, to.path);
    }
    open() {
        const bytes = fs.readFileSync(this.path);
        return {
            readBytes: async (length: number) => new Uint8Array(bytes.subarray(0, length)),
            close: () => {},
        };
    }
    canPreview = jest.fn(async () => File.previews);
    async preview(options: { title?: string }) {
        File.shown.push({ uri: this.uri, ...options });
    }
    /** Whether the system has a viewer, and what it was asked to show. */
    static previews = true;
    static shown: { uri: string; title?: string }[] = [];
}

export class Directory extends Entry {
    override get uri() {
        return `${super.uri}/`;
    }
    create() {
        fs.mkdirSync(this.path, { recursive: true });
    }
    list(): Entry[] {
        return fs
            .readdirSync(this.path, { withFileTypes: true })
            .map((one) => new (one.isDirectory() ? Directory : File)(this, one.name));
    }
    info() {
        const inside = fs.readdirSync(this.path).map((name) => path.join(this.path, name));
        return {
            creationTime: fs.statSync(this.path).mtimeMs,
            size: inside.reduce((sum, file) => sum + fs.statSync(file).size, 0),
        };
    }
}
