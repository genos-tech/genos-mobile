import { ThingsSheet } from "@/features/huddle/things";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("call-things");

export default function CallThings() {
    return <ThingsSheet onReady={onReady} />;
}
