import { useLocalSearchParams } from "expo-router";

import { PersonScreen } from "@/features/people/person-screen";
import { markScreenOpened } from "@/platform/simulator-check";

const onReady = () => markScreenOpened("person");

export default function Person() {
    const { id, name = "" } = useLocalSearchParams<{ id: string; name?: string }>();
    return <PersonScreen key={id} userId={id} name={name} onReady={onReady} />;
}
