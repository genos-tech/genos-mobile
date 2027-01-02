import { DecisionsScreen } from "@/features/notes/decisions-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("decisions");

export default function NotesDecisions() {
    return <DecisionsScreen onReady={onReady} />;
}
