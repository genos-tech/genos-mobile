/**
 * A message, a description and a comment that name everything "@" and "#" can name, for the check
 * with a real finger (`scripts/test-touch.sh`). The pictures do without them.
 */
import { Settings } from "react-native";

export const namesWanted = () => !!Settings.get("genosTestNames");

const words = (text: string) => ({ type: "text", text, styles: {} });
const line = (...content: unknown[]) => ({ type: "paragraph", content });

const task = {
    type: "hashTask",
    props: { projectId: "1", taskId: "test-task-214", displayId: "KSK-214", title: "Hours" },
};
const note = {
    type: "hashNote",
    props: { noteKind: "my", noteId: "test-note-1", title: "Visitors note" },
};
const ben = { type: "mention", props: { userId: "Ben Okafor", userName: "Ben Okafor" } };
const clara = { type: "mention", props: { userId: "Clara Lind", userName: "Clara Lind" } };
const design = { type: "mentionGroup", props: { groupId: "7", groupName: "design" } };
const project = { type: "hashProject", props: { projectId: "1", projectName: "Kiosk launch" } };

/** One on each line, in the order that the check expects. */
export const NAMES = [task, note, ben, design, project].map((name) => line(name));

export const NAMES_IN_TASK = [line(words("Please ask "), ben, words(" about "), project)];
export const NAMES_IN_COMMENT = [line(words("I asked "), clara, words(" too."))];
