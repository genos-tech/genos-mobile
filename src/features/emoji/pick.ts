import { sheetAnswer } from "@/features/navigation/sheet-answer";

/** Opens the picker and gives back what was chosen there. */
export const { ask: pickEmoji, answer: answerEmoji } = sheetAnswer<string>("/emoji");

/** The same without the team's own, for a text that is shown as it is written. */
export const pickPlainEmoji = () => pickEmoji("/emoji?plain=1");
