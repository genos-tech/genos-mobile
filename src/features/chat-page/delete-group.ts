import { sheetAnswer } from "@/features/navigation/sheet-answer";

/** Asks whether a group is deleted, and deletes it. */
const sheet = sheetAnswer<"deleted">("/delete-group");
export const answerDelete = sheet.answer;
export const askToDelete = (id: string) => sheet.ask(`/delete-group?chat=${id}`);
