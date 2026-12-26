import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Message } from "@/components/message-view";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, MIN_TOUCH, radius, spacing, type, useLargeText } from "@/theme";
import { format } from "@shared/format";
import { REPORT_REASONS, type ReportReason, type Safety } from "@shared/safety";

import { afterReport, doneWithReport, type ReportSubject, toReport } from "./actions";
import { Card, ChoiceRow, SwitchRow } from "./sheet-parts";
import { useSafety, useSafetyState } from "./use-safety";

/** A report about one thing. The thing is what was chosen right before the sheet came up. */
export function ReportScreen() {
    const t = useMessages().safety.report;
    const safety = useSafety();
    const [subject] = useState(toReport);
    useEffect(() => doneWithReport, []);
    if (safety && subject) return <ReportForm safety={safety} subject={subject} />;
    return <Message icon="exclamationmark.bubble" title={t.nothing} />;
}

function ReportForm({ safety, subject }: { safety: Safety; subject: ReportSubject }) {
    const all = useMessages().safety;
    const t = all.report;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const large = useLargeText();
    const state = useSafetyState();
    const [reason, setReason] = useState<ReportReason | null>(null);
    const [note, setNote] = useState("");
    /** The person's own pick. Some reasons go to Genos support whatever it is. */
    const [pickedSupport, setPickedSupport] = useState(false);
    const [includeQuestion, setIncludeQuestion] = useState(false);
    const [alsoBlock, setAlsoBlock] = useState(false);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const here = useRef(true);
    useEffect(() => {
        here.current = true;
        return () => {
            here.current = false;
        };
    }, []);

    const answer = subject.item.kind === "assistant_answer";
    const forced = !answer && reason !== null && !!state?.supportReasons.has(reason);
    const toSupport = answer || forced || pickedSupport;
    const person = answer ? undefined : subject.person;
    const values = { name: person?.name ?? "" };
    const blockable = !!person && !state?.ids.has(person.id);

    const send = async () => {
        if (!reason || busy) return;
        setBusy(true);
        setProblem(null);
        const item =
            subject.item.kind === "assistant_answer" && includeQuestion
                ? { ...subject.item, includeQuestion: true as const }
                : subject.item;
        const outcome = await safety.report(item, { reason, note, toSupport: pickedSupport });
        if ("failed" in outcome) {
            const text = outcome.failed === "offline" ? all.block.offline : t[outcome.failed];
            haptics.error();
            // The sheet is gone, and the person believes that it was sent.
            if (!here.current) return Alert.alert(t[subject.title], text);
            setBusy(false);
            setProblem(text);
            announce(text);
            return;
        }
        const block = alsoBlock && blockable ? person : null;
        if (here.current) router.back();
        await afterReport(safety, outcome.goesTo, block);
    };

    const close = (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.close}
            onPress={() => router.back()}
            style={({ pressed }) => ({
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                borderRadius: radius.full,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.sheetFill,
                opacity: pressed ? 0.6 : 1,
            })}
        >
            <SymbolView name="xmark" tintColor={colors.text} size={18} />
        </Pressable>
    );
    const title = (
        <ThemedText
            variant="headline"
            accessibilityRole="header"
            style={large ? { width: "100%" } : { flex: 1, textAlign: "center" }}
        >
            {t[subject.title]}
        </ThemedText>
    );
    const help = answer
        ? t.answerSupportOnly
        : [forced ? t.alwaysSupport : "", format(person ? t.whoSeesPerson : t.whoSees, values)]
              .filter(Boolean)
              .join(" ");

    return (
        <KeyboardAwareScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            bottomOffset={spacing.lg}
            contentContainerStyle={{
                gap: spacing.md,
                paddingTop: 18,
                paddingHorizontal: spacing.md,
                paddingBottom: insets.bottom + spacing.md,
            }}
        >
            <View
                style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: spacing.sm,
                }}
            >
                {close}
                {large ? null : title}
                <Button
                    title={t.send}
                    variant="primary"
                    small
                    busy={busy}
                    disabled={!reason}
                    accessibilityHint={t.sendLabel}
                    onPress={() => void send()}
                />
                {large ? title : null}
            </View>

            {problem ? (
                <ThemedText variant="secondary" style={{ color: colors.danger }}>
                    {problem}
                </ThemedText>
            ) : null}

            {subject.quote ? (
                <View
                    accessible
                    style={{
                        gap: spacing.xs,
                        padding: spacing.md,
                        borderRadius: radius.card,
                        borderCurve: "continuous",
                        backgroundColor: colors.sheetFill,
                    }}
                >
                    <ThemedText variant="footnote">
                        {[subject.quote.name, subject.quote.time].filter(Boolean).join(", ")}
                    </ThemedText>
                    <ThemedText
                        variant="secondary"
                        numberOfLines={4}
                        style={{ color: colors.text }}
                    >
                        {subject.quote.text}
                    </ThemedText>
                </View>
            ) : null}

            <View accessibilityRole="radiogroup" accessibilityLabel={t.reason}>
                <Card>
                    {REPORT_REASONS.map((one, index) => (
                        <ChoiceRow
                            key={one}
                            first={index === 0}
                            title={t.reasons[one]}
                            chosen={reason === one}
                            onPress={() => {
                                haptics.selection();
                                setReason(one);
                            }}
                        />
                    ))}
                </Card>
            </View>

            <Card>
                <TextInput
                    accessibilityLabel={t.note}
                    accessibilityHint={t.noteHint}
                    placeholder={t.note}
                    placeholderTextColor={colors.textSecondary}
                    selectionColor={colors.accent}
                    value={note}
                    onChangeText={setNote}
                    multiline
                    maxLength={1_000}
                    style={[
                        type.body.style,
                        { minHeight: MIN_TOUCH + spacing.xs, padding: spacing.md },
                    ]}
                />
            </Card>

            <View style={{ gap: spacing.xs }}>
                <ThemedText variant="footnote" style={{ marginStart: spacing.md }}>
                    {t.sendTo}
                </ThemedText>
                <View accessibilityRole="radiogroup" accessibilityLabel={t.sendTo}>
                    <Card>
                        <ChoiceRow
                            first
                            title={t.managers}
                            chosen={!toSupport}
                            disabled={answer || forced}
                            onPress={() => setPickedSupport(false)}
                        />
                        <ChoiceRow
                            title={t.support}
                            chosen={toSupport}
                            onPress={() => setPickedSupport(true)}
                        />
                    </Card>
                </View>
                <ThemedText variant="footnote" style={{ marginHorizontal: spacing.md }}>
                    {help}
                </ThemedText>
            </View>

            {answer || blockable ? (
                <Card>
                    {answer ? (
                        <SwitchRow
                            first
                            title={t.includeQuestion}
                            hint={t.includeQuestionHint}
                            value={includeQuestion}
                            onChange={setIncludeQuestion}
                        />
                    ) : (
                        <SwitchRow
                            first
                            title={format(t.alsoBlock, values)}
                            hint={t.alsoBlockHint}
                            value={alsoBlock}
                            onChange={setAlsoBlock}
                        />
                    )}
                </Card>
            ) : null}
        </KeyboardAwareScrollView>
    );
}
