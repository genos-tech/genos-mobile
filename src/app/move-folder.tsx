import { MoveFolderScreen } from "@/features/notes/move-folder-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("move-folder");

export default function MoveFolder() {
    return <MoveFolderScreen onReady={onReady} />;
}
