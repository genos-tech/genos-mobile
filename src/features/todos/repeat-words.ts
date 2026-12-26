/** A rule of a repeating to-do in words, as the web app says it. */
import { weekday } from "@/features/projects/weekdays";
import type { Messages } from "@/i18n";
import { format } from "@shared/format";
import type { RepeatSpec } from "@shared/repeats";

/** Monday first, as the days are chosen. A rule counts from Sunday. */
export const fromMonday = (day: number) => day || 7;

export function ruleWords(t: Messages, language: string, spec: RepeatSpec): string {
    const words = t.todoSetup.repeats;
    const { every, interval: n } = spec;
    if (every === "DAILY") return n > 1 ? format(words.everyDays, { n }) : words.daily;
    if (every === "MONTHLY") return n > 1 ? format(words.everyMonths, { n }) : words.monthly;
    if (every === "YEARLY") return n > 1 ? format(words.everyYears, { n }) : words.yearly;
    const days = spec.weekdays
        .map(fromMonday)
        .sort((a, b) => a - b)
        .map((day) => weekday(day, language, "short"))
        .join(language === "ja" ? "・" : ", ");
    if (!days) return n > 1 ? format(words.everyWeeks, { n }) : words.weekly;
    return n > 1 ? format(words.everyWeeksOn, { n, days }) : format(words.weeklyOn, { days });
}
