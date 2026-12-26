import { useEffect } from "react";

import { NoteScreen } from "@/features/notes/note-screen";
import { markScreenOpened } from "@/platform/simulator-check";

export default function Note() {
    useEffect(() => markScreenOpened("note"), []);
    return <NoteScreen />;
}
