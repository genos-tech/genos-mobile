import { ShareScreen } from "@/features/share/share-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("share");

export default function Share() {
    return <ShareScreen onReady={onReady} />;
}
