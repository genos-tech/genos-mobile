import { useLocalSearchParams } from "expo-router";

import { EventScreen } from "@/features/calendar/event-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("event");

export default function Event() {
    const { id } = useLocalSearchParams<{ id: string }>();
    return <EventScreen id={id} onReady={onReady} />;
}
