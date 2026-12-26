import { EarlierScreen } from "@/features/ask/earlier-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("ask-earlier");

export default function EarlierQuestions() {
    return <EarlierScreen onReady={onReady} />;
}
