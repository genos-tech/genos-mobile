/** A form with one file in it, as a server reads it. The file is held in memory: for small ones. */

export interface FormFile {
    /** The name of the field that the server looks for. */
    field: string;
    name: string;
    mime: string;
    bytes: Uint8Array;
}

// Every JavaScript runtime has it. Declared here because this folder has no platform types.
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

/** So that a name or a type cannot end its line or its quotes, and add a field of its own. */
const safe = (text: string) =>
    text
        .replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, "")
        .replaceAll("\\", "_")
        .replaceAll('"', "%22");

export function formBody(
    fields: Record<string, string>,
    { field, name, mime, bytes }: FormFile
): { type: string; body: Uint8Array } {
    const boundary = `genos-${Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join("")}`;
    const head = Object.entries(fields)
        .map(
            ([key, value]) =>
                `--${boundary}\r\nContent-Disposition: form-data; name="${safe(key)}"\r\n\r\n${value}\r\n`
        )
        .concat(
            `--${boundary}\r\nContent-Disposition: form-data; name="${safe(field)}"; filename="${safe(name)}"\r\n` +
                `Content-Type: ${safe(mime)}\r\n\r\n`
        )
        .join("");
    const encoder = new TextEncoder();
    const parts = [encoder.encode(head), bytes, encoder.encode(`\r\n--${boundary}--\r\n`)];
    const body = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) {
        body.set(part, at);
        at += part.length;
    }
    return { type: `multipart/form-data; boundary=${boundary}`, body };
}
