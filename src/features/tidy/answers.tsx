/**
 * The two answers under a line of a tidy report (MIP-4100), as on the web: one press, one fix.
 * The result stands where the buttons were, with Undo; a press that did not go through says why.
 * Somebody else's task, or one with open sub-tasks, is asked about first.
 */
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { ThemedText } from "@/components/themed-text";
import { openDay } from "@/features/pick/day";
import { useMessages } from "@/i18n";
import { dateOf, useTimes } from "@/i18n/time";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { useToday } from "@/platform/use-today";
import { colors, spacing } from "@/theme";
import { format } from "@shared/format";
import {
    answersOf,
    taskName,
    type Tidy,
    type TidyAnswer,
    type TidyEntry,
    type TidyLine,
} from "@shared/tidy";

import { openTidyPlace, openTidySame } from "./request";
import { askOf, doneOf, labelOf, problemOf } from "./words";

/** From this text size on, the two answers stand one over the other. */
const STACKED_FROM = 1.3;

export function TidyAnswers({
    line,
    tidy,
    on,
    entry,
}: {
    line: TidyLine;
    tidy: Tidy;
    on: boolean;
    entry: TidyEntry | undefined;
}) {
    const w = useMessages().tidy;
    const times = useTimes();
    const now = useToday();
    const router = useRouter();
    const stacked = useWindowDimensions().fontScale > STACKED_FROM;
    const [asking, setAsking] = useState("");
    const says = { words: w, times, now };
    const name = [line.displayId, line.title].filter(Boolean).join(" ");

    const phase = entry?.phase;
    const done =
        entry?.done && (phase === "done" || phase === "undoing" || phase === "undo-failed")
            ? entry.done
            : null;
    const problem = problemOf(w, phase);
    // After these a press would only be refused again. A refusal of one date is about that date.
    const refused = entry?.refused ?? [];
    const closed = ["gone", "changed", "undo-changed", "archived"].concat(
        refused.length ? [] : ["members", "view-only"]
    );
    const offers =
        !on || done || closed.includes(phase ?? "")
            ? []
            : answersOf(line, dateOf(now)).filter((one) => !refused.includes(one.id));
    const chosen = offers.find((one) => one.id === asking);
    const saving = phase === "saving";
    // The question of the press in hand comes before what an earlier press ran into.
    const ask = chosen?.ask ? askOf(says, chosen.ask) : "";
    const said = ask || problem || (phase === "undone" ? w.undone : "");
    const result = done ? doneOf(says, done) : "";

    // What happened is felt once, and read aloud; not what was already so when the screen came.
    const before = useRef(phase);
    useEffect(() => {
        if (before.current === phase) return;
        const pressed = before.current === "saving" || before.current === "undoing";
        before.current = phase;
        if (!pressed) return;
        const words = result || problem || (phase === "undone" ? w.undone : "");
        if (phase === "done") haptics.success();
        else if (problem) haptics.error();
        if (words) announce(words);
    }, [phase, result, problem, w]);

    // A second tap confirms, so the question is heard before it.
    useEffect(() => {
        if (ask) announce(ask);
    }, [ask]);

    const run = ({ run }: TidyAnswer) => {
        switch (run.kind) {
            case "status":
                return void tidy.setStatus(line, run.to);
            case "put":
                return void tidy.put(line, run.parentId, run.place);
            case "date":
                return void tidy.moveDate(line, run.move, run.date, false);
            case "keep":
                return void tidy.keep(line);
            case "different":
                return void tidy.different(line);
            case "compare":
                return openTidySame(router, line);
            case "pickPlace":
                return openTidyPlace(router, line, run.allowNone);
            case "pickDate":
                return openDay(router, {
                    title: `${taskName(run.move, 24)} · ${w.dateField}`,
                    day: null,
                    ahead: run.move.field === "due_date",
                    onPick: (day) => day && void tidy.moveDate(line, run.move, day, true),
                });
        }
    };
    const press = (answer: TidyAnswer) => {
        if (answer.ask && asking !== answer.id) return setAsking(answer.id);
        setAsking("");
        run(answer);
    };

    // For the pictures of the simulator check: one of each state, on the line that has it.
    const shot = (wanted: boolean, answer: TidyAnswer | undefined) =>
        wanted && answer ? () => press(answer) : null;
    useTestPress("tidy-ask", shot(!!line.fix.owner, offers[0]));
    useTestPress("tidy-done", shot(line.fix.code === "still_needed", offers[0]));
    useTestPress("tidy-place", shot(line.fix.code === "under_finished" && !asking, offers[1]));
    useTestPress("tidy-compare", shot(line.fix.code === "same", offers[0]));

    if (!offers.length && !said && !done) return null;
    return (
        <View style={{ gap: spacing.sm, paddingBottom: 10 }}>
            {said ? (
                <ThemedText
                    variant="footnote"
                    accessibilityRole={problem && !ask ? "alert" : undefined}
                    style={problem && !ask ? { color: colors.danger } : undefined}
                >
                    {said}
                </ThemedText>
            ) : null}
            {done ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                    <LineSymbol name="checkmark" size={15} tintColor={colors.ok} />
                    <ThemedText variant="footnote" style={{ flex: 1 }}>
                        {result}
                    </ThemedText>
                    <Button
                        variant="link"
                        title={w.undo}
                        spoken={format(w.undoNamed, { task: name })}
                        busy={phase === "undoing"}
                        onPress={() => void tidy.undo(line)}
                    />
                </View>
            ) : offers.length ? (
                // Two answers of one size: neither is the suggested one.
                <View style={{ flexDirection: stacked ? "column" : "row", gap: spacing.sm }}>
                    {(chosen ? [chosen] : offers).map((answer) => {
                        const label = labelOf(says, answer.label);
                        return (
                            <Button
                                key={answer.id}
                                small
                                variant={chosen ? "primary" : "neutral"}
                                title={label}
                                spoken={`${label}: ${name}`}
                                busy={saving}
                                onPress={() => press(answer)}
                                style={stacked ? undefined : { flex: 1 }}
                            />
                        );
                    })}
                    {chosen ? (
                        <Button
                            small
                            variant="link"
                            title={w.cancel}
                            onPress={() => setAsking("")}
                        />
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}
