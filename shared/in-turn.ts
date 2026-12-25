/** Runs work one after the other for each id, so two quick taps end as the person saw them. */
export function createTurns() {
    const running = new Map<string, Promise<unknown>>();
    return function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
        const result = (running.get(id) ?? Promise.resolve()).then(work, work);
        const last = result
            .catch(() => {})
            .then(() => {
                if (running.get(id) === last) running.delete(id);
            });
        running.set(id, last);
        return result;
    };
}
