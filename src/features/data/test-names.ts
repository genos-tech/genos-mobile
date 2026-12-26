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
/** Invented people have their name as their id. A real id has no space, so one has such an id. */
export const testId = (name: string) => (name === "Daniel Reyes" ? "daniel" : name);
const daniel = (userName: string) => ({
    type: "mention",
    props: { userId: "daniel", userName },
});
const design = { type: "mentionGroup", props: { groupId: "7", groupName: "design" } };
const project = { type: "hashProject", props: { projectId: "1", projectName: "Kiosk launch" } };

/** One on each line, in the order that the check expects. */
export const NAMES = [task, note, daniel("Daniel Reyes"), design, project].map((name) =>
    line(name)
);

export const NAMES_IN_TASK = [
    line(words("Please ask "), daniel("Daniel Reyes"), words(" about "), project),
];
export const NAMES_IN_COMMENT = [line(words("I asked "), daniel("Daniel"), words(" too."))];
