import { CallScreen } from "@/features/huddle/call-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("call");

export default function Call() {
    return <CallScreen onReady={onReady} />;
}
