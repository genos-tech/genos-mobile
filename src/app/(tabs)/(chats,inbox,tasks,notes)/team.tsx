import { TeamScreen } from "@/features/people/team-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("team");

export default function Team() {
    return <TeamScreen onReady={onReady} />;
}
