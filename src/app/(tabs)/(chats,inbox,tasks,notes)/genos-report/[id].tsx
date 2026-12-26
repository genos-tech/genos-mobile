import { useLocalSearchParams } from "expo-router";

import { ReportScreen } from "@/features/inbox/report-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("genos-report");

export default function GenosReport() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <ReportScreen key={id} id={id} onReady={onReady} />;
}
