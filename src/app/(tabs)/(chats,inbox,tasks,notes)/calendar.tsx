import { CalendarScreen } from "@/features/calendar/calendar-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("calendar");

export default function Calendar() {
    return <CalendarScreen onReady={onReady} />;
}
