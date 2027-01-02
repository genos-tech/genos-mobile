import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { confirmButton } from "@/components/confirm-button";
import { Message } from "@/components/message-view";
import { ROW_START } from "@/components/rows";
import { SheetClose } from "@/components/sheet-close";
import { ThemedText } from "@/components/themed-text";
import { useMessages } from "@/i18n";
import { openWebsite } from "@/platform/browser";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { colors, MIN_TOUCH, radius, spacing, type } from "@/theme";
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
    return (
        <>
            <SheetClose />
            <Message icon="exclamationmark.bubble" title={t.nothing} />
        </>
    );
}

function ReportForm({ safety, subject }: { safety: Safety; subject: ReportSubject }) {
    const messages = useMessages();
    const all = messages.safety;
    const t = all.report;
    const router = useRouter();
    const insets = useSafeAreaInsets();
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
    const reasons: readonly ReportReason[] =
        answer && state?.answerWrong ? ["wrong", ...REPORT_REASONS] : REPORT_REASONS;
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

    const help = answer
        ? t.answerSupportOnly
        : [forced ? t.alwaysSupport : "", format(person ? t.whoSeesPerson : t.whoSees, values)]
              .filter(Boolean)
              .join(" ");

    return (
        <>
            <Stack.Screen options={{ title: t[subject.title] }} />
            <SheetClose />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button
                    {...confirmButton(!reason || busy)}
                    accessibilityLabel={t.sendLabel}
                    onPress={() => void send()}
                >
                    {busy ? t.sending : t.send}
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <KeyboardAwareScrollView
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                bottomOffset={spacing.lg}
                contentContainerStyle={{
                    gap: spacing.md,
                    paddingTop: spacing.sm,
                    paddingHorizontal: spacing.md,
                    paddingBottom: insets.bottom + spacing.md,
                }}
            >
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
                            padding: ROW_START,
                            borderRadius: radius.rows,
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

                <View>
                    <ThemedText
                        variant="headline"
                        accessibilityRole="header"
                        style={{ marginStart: ROW_START, marginBottom: spacing.xs }}
                    >
                        {t.question}
                    </ThemedText>
                    <View accessibilityRole="radiogroup" accessibilityLabel={t.reason}>
                        <Card>
                            {reasons.map((one, index) => (
                                <ChoiceRow
                                    ring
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
                    <Button
                        variant="link"
                        title={t.rules}
                        accessibilityRole="link"
                        accessibilityHint={messages.signIn.opensBrowser}
                        onPress={() => void openWebsite("/community-rules")}
                        style={{ alignSelf: "flex-start", paddingHorizontal: ROW_START }}
                    />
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
                            {
                                minHeight: MIN_TOUCH + spacing.xs,
                                paddingHorizontal: ROW_START,
                                paddingVertical: ROW_START,
                            },
                        ]}
                    />
                </Card>

                {blockable ? (
                    <Card>
                        <SwitchRow
                            first
                            title={format(t.alsoBlock, values)}
                            hint={t.alsoBlockHint}
                            value={alsoBlock}
                            onChange={setAlsoBlock}
                        />
                    </Card>
                ) : null}

                {/* Nothing to choose for an answer of Genos: it is only said who sees it. */}
                {answer ? (
                    <ThemedText variant="footnote" style={{ marginHorizontal: ROW_START }}>
                        {help}
                    </ThemedText>
                ) : (
                    <View style={{ gap: spacing.xs }}>
                        <ThemedText variant="footnote" style={{ marginStart: ROW_START }}>
                            {t.sendTo}
                        </ThemedText>
                        <View accessibilityRole="radiogroup" accessibilityLabel={t.sendTo}>
                            <Card>
                                <ChoiceRow
                                    first
                                    title={t.managers}
                                    chosen={!toSupport}
                                    disabled={forced}
                                    onPress={() => setPickedSupport(false)}
                                />
                                <ChoiceRow
                                    title={t.support}
                                    chosen={toSupport}
                                    onPress={() => setPickedSupport(true)}
                                />
                            </Card>
                        </View>
                        <ThemedText variant="footnote" style={{ marginHorizontal: ROW_START }}>
                            {help}
                        </ThemedText>
                    </View>
                )}

                {answer ? (
                    <Card>
                        <SwitchRow
                            first
                            title={t.includeQuestion}
                            hint={t.includeQuestionHint}
                            value={includeQuestion}
                            onChange={setIncludeQuestion}
                        />
                    </Card>
                ) : null}
            </KeyboardAwareScrollView>
        </>
    );
}
