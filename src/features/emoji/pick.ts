import { sheetAnswer } from "@/features/navigation/sheet-answer";

/** Opens the picker and gives back what was chosen there. */
export const { ask: pickEmoji, answer: answerEmoji } = sheetAnswer<string>("/emoji");
