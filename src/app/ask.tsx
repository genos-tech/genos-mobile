import { AskScreen } from "@/features/ask/ask-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("ask");

export default function Ask() {
    return <AskScreen onReady={onReady} />;
}
