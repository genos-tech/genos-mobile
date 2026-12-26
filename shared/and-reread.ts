/**
 * Makes a change, then has what is shown read again: also after a failure, as one without an
 * answer may have been made. Fails as the change does.
 */
export async function andReread(
    change: () => Promise<unknown>,
    /** Never fails. */
    reread: () => Promise<void>
): Promise<void> {
    try {
        await change();
    } catch (error) {
        void reread();
        throw error;
    }
    await reread();
}
