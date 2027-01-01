import { MoveNoteScreen } from "@/features/notes/move-note-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("move-note");

export default function MoveNote() {
    return <MoveNoteScreen onReady={onReady} />;
}
