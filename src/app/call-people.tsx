import { PeopleSheet } from "@/features/huddle/people-sheet";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("call-people");

export default function CallPeople() {
    return <PeopleSheet onReady={onReady} />;
}
