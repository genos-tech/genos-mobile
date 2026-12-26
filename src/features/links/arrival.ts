/** A notification or a link that brought the person somewhere: it wins over where they were. */
let last: number | null = null;

export function arrived(): void {
    last = Date.now();
}

export const arrivedSince = (time: number): boolean => last !== null && last >= time;
