/** Invites people to the team by mail, and says what became of each address. */
import { Stack, useRouter } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useState } from "react";
import { type ColorValue, View } from "react-native";

import { confirmButton } from "@/components/confirm-button";
import { FormScreen } from "@/components/form-screen";
import { CardRow, placeOf, ROW_START } from "@/components/rows";
import { TextField } from "@/components/text-field";
import { ThemedText } from "@/components/themed-text";
import { useDataState } from "@/features/data/data";
import { useMessages } from "@/i18n";
import { haptics } from "@/platform/haptics";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, spacing, useIconScale } from "@/theme";
import { format } from "@shared/format";
import { type Invited, MOST_INVITES, readEmails } from "@shared/team-admin";

import { EditForm } from "./edit-form";
import { useSaving } from "./use-my-profile";
import { useTeam } from "./use-people";

const SIGNS: Record<Invited["status"], [SymbolViewProps["name"], ColorValue]> = {
    sent: ["checkmark.circle.fill", colors.ok],
    already_invited_resent: ["checkmark.circle.fill", colors.ok],
    already_member: ["person.crop.circle.badge.checkmark", colors.textSecondary],
    invalid_email: ["exclamationmark.circle.fill", colors.danger],
    failed: ["exclamationmark.circle.fill", colors.danger],
};

export function InviteScreen() {
    const t = useMessages();
    const words = t.invite;
    const data = useDataState();
    const admin = data.status === "ready" ? data.data.teamAdmin : null;
    const [text, setText] = useState("");
    const [results, setResults] = useState<Invited[] | null>(null);
    const { busy, problem, say, clear, run } = useSaving(words);
    const { team } = useTeam();

    const send = (typed: string) => {
        const { emails, wrong } = readEmails(typed);
        if (wrong.length) return say(format(words.invalid, { emails: wrong.join(", ") }));
        if (!emails.length) return say(words.empty);
        if (emails.length > MOST_INVITES) {
            return say(format(words.tooMany, { count: MOST_INVITES }));
        }
        let answer: Invited[] = [];
        return run(
            async () => {
                answer = await admin!.invite(emails);
            },
            () => {
                haptics.success();
                announce(
                    answer.map((one) => `${one.email}, ${words.results[one.status]}`).join(". ")
                );
                setResults(answer);
            }
        );
    };
    useTestPress(
        "invite-results",
        admin && (() => send("ines@example.com, tom@example.com, ben@example.com")),
        () => results !== null
    );

    if (results) return <Results results={results} />;
    return (
        <>
            {/* With several teams one would else invite into the wrong one. */}
            {team?.name ? (
                <Stack.Screen options={{ title: format(words.titleTo, { team: team.name }) }} />
            ) : null}
            <EditForm
                screen="invite"
                changed={!!text.trim()}
                ready={!!admin}
                busy={busy}
                problem={problem}
                save={words.send}
                saving={words.sending}
                onSave={() => void send(text)}
            >
                <View style={{ gap: spacing.xs }}>
                    <TextField
                        label={words.field}
                        value={text}
                        multiline
                        autoFocus
                        editable={!busy}
                        keyboardType="email-address"
                        textContentType="emailAddress"
                        autoCapitalize="none"
                        autoCorrect={false}
                        spellCheck={false}
                        onChangeText={(next) => {
                            clear();
                            setText(next);
                        }}
                        style={{ minHeight: 72, textAlignVertical: "top" }}
                    />
                    <ThemedText variant="footnote" style={{ paddingHorizontal: ROW_START }}>
                        {words.hint}
                    </ThemedText>
                </View>
            </EditForm>
        </>
    );
}

function Results({ results }: { results: Invited[] }) {
    const words = useMessages().invite;
    const router = useRouter();
    const scale = useIconScale();
    return (
        <>
            {/* Nothing is lost any more. */}
            <Stack.Screen options={{ gestureEnabled: true }} />
            <Stack.Toolbar placement="right">
                <Stack.Toolbar.Button {...confirmButton()} onPress={() => router.back()}>
                    {words.done}
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
            <FormScreen>
                {/* The cards have the screen's margin of their own. */}
                <View style={{ marginHorizontal: -spacing.md }}>
                    {results.map(({ email, status }, index) => (
                        <CardRow
                            key={email}
                            {...placeOf(index, results.length)}
                            onSheet
                            label={`${email}, ${words.results[status]}`}
                            style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: spacing.sm,
                                minHeight: 52,
                                paddingVertical: spacing.sm,
                            }}
                        >
                            <SymbolView
                                name={SIGNS[status][0]}
                                size={20 * scale}
                                tintColor={SIGNS[status][1]}
                            />
                            <View style={{ flex: 1, gap: 2 }}>
                                <ThemedText>{email}</ThemedText>
                                <ThemedText variant="footnote">{words.results[status]}</ThemedText>
                            </View>
                        </CardRow>
                    ))}
                </View>
            </FormScreen>
        </>
    );
}
