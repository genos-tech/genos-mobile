/** The times that are offered in quick capture. */
const MINUTE = 60_000;
const MORNING = 9;

const morningIn = (now: number, days: number): number => {
    const day = new Date(now);
    day.setDate(day.getDate() + days);
    return day.setHours(MORNING, 0, 0, 0);
};

/** The same choices as in the web app. */
export function reminderTimes(now = Date.now()) {
    const monday = (8 - new Date(now).getDay()) % 7 || 7;
    return {
        minutes: now + 20 * MINUTE,
        hour: now + 60 * MINUTE,
        hours: now + 180 * MINUTE,
        // On a Sunday both are the same moment.
        mornings: monday === 1 ? [morningIn(now, 1)] : [morningIn(now, 1), morningIn(now, monday)],
    };
}
