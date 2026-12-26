/** A report that waits for this person's answer, among the requests of the Inbox. */
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { View } from "react-native";

import { useDataState } from "@/features/data/data";
import type { ChatNames } from "@shared/inbox-row";
import type { Item } from "@shared/inbox-server";

import { ReportCard } from "./report-card";

export function ReportRequest({ item, names }: { item: Item; names: ChatNames }) {
    const state = useDataState();
    const inbox = state.status === "ready" ? state.data.inbox : null;
    const answered = useRef(false);
    // The answer stays on the card until the person has moved on.
    useFocusEffect(
        useCallback(
            () => () => {
                if (!answered.current) return;
                answered.current = false;
                void inbox?.refresh();
            },
            [inbox]
        )
    );
    const { optionals, body } = item;
    const title = body && !Array.isArray(body) ? (body as { title?: unknown }).title : null;
    const fallback = typeof title === "string" ? title : "";
    return (
        <View style={{ marginBottom: 10 }}>
            <ReportCard
                reportId={String(optionals.report_id ?? "")}
                fallback={fallback}
                closed={item.status === "approved"}
                chatName={names.name}
                onAnswered={() => (answered.current = true)}
            />
        </View>
    );
}
