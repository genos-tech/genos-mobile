import { NotesScreen } from "@/features/notes/notes-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("notes");

export default function Notes() {
    return <NotesScreen onReady={onReady} />;
}
