import { sheetAnswer } from "@/features/navigation/sheet-answer";

/** Asks how a group is deleted, and deletes it. "archive": the person would rather do that. */
const sheet = sheetAnswer<"deleted" | "archive">("/delete-group");
export const answerDelete = sheet.answer;
export const askToDelete = (id: string) => sheet.ask(`/delete-group?chat=${id}`);
