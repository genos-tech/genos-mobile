/** A rule of a repeating task in words, as the web app says it. */
import { weekday } from "@/features/projects/weekdays";
import type { Messages } from "@/i18n";
import { format } from "@shared/format";
import type { RepeatRule } from "@shared/task-repeat";

/** "25th", only in English: the other languages write the number into their own sentence. */
function dayOfMonth(day: number, language: string): string {
    if (!language.startsWith("en")) return String(day);
    const teen = day % 100 >= 11 && day % 100 <= 13;
    const ending = teen ? "th" : (["th", "st", "nd", "rd"][day % 10] ?? "th");
    return `${day}${ending}`;
}

/** "Monthly on the 25th", "Weekly on Mon, Thu". */
export function taskRuleWords(t: Messages, language: string, rule: RepeatRule): string {
    const words = t.taskRepeat;
    switch (rule.frequency) {
        case "daily":
            return words.daily;
        case "weekdays":
            return words.ruleWeekdays;
        case "weekly": {
            const days = [...rule.weekdays]
                .sort((a, b) => a - b)
                .map((day) => weekday(day + 1, language, "short"));
            return format(words.ruleWeekly, { days: days.join(words.listComma) });
        }
        case "monthly":
            return format(words.ruleMonthly, { day: dayOfMonth(rule.monthDay ?? 1, language) });
    }
}
