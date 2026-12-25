import { SectionScreen } from "@/features/notes/section-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("notes-section");

export default function NotesSection() {
    return <SectionScreen onReady={onReady} />;
}
