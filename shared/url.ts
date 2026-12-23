/**
 * The address of a server the app may talk to, or null. Release builds take encrypted addresses
 * only; development builds also a server on the developer's machine.
 */
export function serverBase(value: string | undefined, allowPlain: boolean): string | null {
    const match = /^(https?):\/\/([A-Za-z0-9.-]+)(:\d{1,5})?(\/[A-Za-z0-9._/-]*)?$/.exec(
        value ?? ""
    );
    if (!match) return null;
    const [, scheme] = match;
    if (scheme !== "https" && !allowPlain) return null;
    return match[0].replace(/\/+$/, "");
}
