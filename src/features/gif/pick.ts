import { sheetAnswer } from "@/features/navigation/sheet-answer";
import type { Gif } from "@shared/gif";

/** Opens the GIF search and gives back what was chosen there. */
export const { ask: pickGif, answer: answerGif } = sheetAnswer<Gif>("/gif");
