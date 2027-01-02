/**
 * The call: who is in it, and what one can do. Leaving is the only end of it: the arrow at the top
 * only puts the screen away, and `CallMark` leads back.
 */
import { useKeepAwake } from "expo-keep-awake";
import { useIsFocused, useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { type ComponentProps, useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { LineSymbol } from "@/components/line-symbol";
import { Press } from "@/components/press";
import { ThemedText } from "@/components/themed-text";
import { useChat } from "@/features/chats/use-chats";
import { useBlockedIds } from "@/features/safety/use-safety";
import { useMessages } from "@/i18n";
import { announce } from "@/platform/screen-reader";
import { useTestPress } from "@/platform/test-press";
import { colors, icons, MIN_TOUCH, radius, spacing, useLargeText } from "@/theme";
import { quieted } from "@shared/chat-row";
import { isUnread } from "@shared/chats";
import { format } from "@shared/format";
import { ALONE_ENDS_MS, type CallPerson } from "@shared/huddle-call";

import { loadedMedia, nameOf, openCall, type Picture, useCall } from "./huddle";
import { openChatOfCall, showPeople, showSettings } from "./open-huddle";
import { ReactTray } from "./react-tray";
import { ROUND, RoundButton, WORD_ROOM } from "./round-button";
import { askToShareScreen, canShareScreen, screenShare } from "./share-screen";
import { SignalMarks } from "./signal-marks";
import { ThingsLine } from "./things";
import { timeOf, useEverySecond } from "./time";

const GAP = spacing.sm;
/** Lower than this, faces are too small: then the tiles scroll. */
const LEAST_TILE = 150;

export function CallScreen({ onReady }: { onReady?: () => void }) {
    const messages = useMessages();
    const t = messages.huddle;
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const call = useCall();
    const blocked = useBlockedIds();
    const ofCall = useChat(call?.channelId ?? "");
    const chat = ofCall && quieted(ofCall, blocked);
    const [reacting, setReacting] = useState(false);
    const focused = useIsFocused();
    useTestPress("call-tray", call?.canReact ? () => setReacting(true) : null);
    useTestPress("call-chat", chat && call ? () => openChatOfCall(call.channelId) : null);
    const [area, setArea] = useState({ width: 0, height: 0 });
    useKeepAwake("huddle");

    const over = call === null;
    useEffect(() => {
        // It ended, here or by itself: what is said about that is over the screen under this one.
        if (over && focused) router.back();
    }, [over, focused, router]);
    const connected = call?.phase === "connected";
    const phase = call?.phase;
    const settled = !!phase && phase !== "connecting";
    useEffect(() => {
        if (settled) onReady?.();
    }, [settled, onReady]);
    const said =
        phase === "reconnecting" || phase === "lost"
            ? t.messages.lost
            : phase === "moved"
              ? t.messages.moved
              : null;
    useEffect(() => {
        if (said) announce(said);
    }, [said]);
    if (!call) return <View style={{ flex: 1, backgroundColor: colors.background }} />;

    const me = call.people.find((person) => person.isMe);
    const moved = call.phase === "moved";
    const usable = connected || call.phase === "reconnecting";
    // A shared screen is what everybody looks at, so it comes first and as wide as the phone.
    // One's own is a line with Stop: it would show itself inside itself.
    const screens = call.people.filter((person) => person.screen && !person.isMe);
    const { people } = call;
    const columns = people.length > 2 || screens.length ? 2 : 1;
    const lines = Math.ceil(people.length / columns);
    const shared = screens.length * (area.width * (10 / 16) + GAP);
    const fits = (area.height - shared - GAP * (lines - 1)) / Math.max(1, lines);
    const height = Math.max(LEAST_TILE, Math.floor(fits));
    const width = Math.floor((area.width - GAP * (columns - 1)) / columns);
    const below = Math.max(insets.bottom, spacing.md);
    const sharing = !!me?.screen;
    // All of them in one line, also on the narrowest phone with the camera on.
    const buttons = 5 + (me?.camera ? 1 : 0) + (canShareScreen ? 1 : 0);
    const room = window.width - 2 * spacing.sm;
    const round = Math.min(ROUND, Math.floor((room - GAP * (buttons - 1)) / buttons));
    // Each word has its button's share of the line.
    const share = Math.min(ROUND + spacing.lg, Math.floor(room / buttons) - spacing.xs);
    const { canReact } = call;

    return (
        <View
            style={{
                flex: 1,
                gap: spacing.md,
                paddingTop: insets.top + spacing.xs,
                paddingBottom: below,
                backgroundColor: colors.background,
            }}
        >
            <View
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                    paddingHorizontal: spacing.sm,
                }}
            >
                <View style={{ flexDirection: "row" }}>
                    <BarButton
                        icon="chevron.down"
                        label={t.controls.minimize}
                        onPress={() => router.back()}
                    />
                    {moved ? null : (
                        <BarButton
                            icon="gearshape"
                            label={t.settings.open}
                            onPress={showSettings}
                        />
                    )}
                </View>
                <View style={{ flex: 1, alignItems: "center" }}>
                    <ThemedText
                        variant="headline"
                        accessibilityRole="header"
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.6}
                    >
                        {call.chatName}
                    </ThemedText>
                    <Standing />
                </View>
                {moved ? (
                    // As wide as the arrow, so that the name stands in the middle.
                    <View style={{ width: MIN_TOUCH }} />
                ) : (
                    // Two on each side, so that the name stands in the middle.
                    <View
                        style={{
                            flexDirection: "row",
                            justifyContent: "flex-end",
                            minWidth: 2 * MIN_TOUCH,
                        }}
                    >
                        {chat ? (
                            <BarButton
                                icon="bubble.left"
                                dot={isUnread(chat)}
                                label={isUnread(chat) ? t.openChatNew : t.openChat}
                                onPress={() => openChatOfCall(call.channelId)}
                            />
                        ) : null}
                        <BarButton
                            icon="person.badge.plus"
                            label={t.invite.title}
                            onPress={showPeople}
                        />
                    </View>
                )}
            </View>
            {moved ? null : <ThingsLine />}
            <View
                style={{ flex: 1, marginHorizontal: spacing.md }}
                onLayout={({ nativeEvent }) => setArea(nativeEvent.layout)}
            >
                {area.width && !moved ? (
                    <ScrollView
                        alwaysBounceVertical={false}
                        contentContainerStyle={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            gap: GAP,
                        }}
                    >
                        {screens.map((person) => (
                            <ScreenTile
                                key={`${person.id} screen`}
                                person={person}
                                width={area.width}
                            />
                        ))}
                        {people.map((person) => (
                            <PersonTile
                                key={person.id}
                                person={person}
                                width={width}
                                height={height}
                            />
                        ))}
                    </ScrollView>
                ) : moved ? (
                    <Moved />
                ) : null}
            </View>
            <Notices />
            <View
                style={{
                    flexDirection: "row",
                    justifyContent: "space-evenly",
                    paddingHorizontal: spacing.sm,
                    minHeight: ROUND + WORD_ROOM,
                }}
            >
                {moved ? null : (
                    <>
                        <RoundButton
                            icon={me?.micOn ? "mic.fill" : "mic.slash.fill"}
                            size={round}
                            on={!!me?.micOn}
                            label={me?.micOn ? t.controls.mute : t.controls.unmute}
                            word={t.words.mic}
                            width={share}
                            disabled={!usable}
                            onPress={() => void openCall()?.toggle("microphone")}
                        />
                        <RoundButton
                            icon={me?.camera ? "video.fill" : "video.slash.fill"}
                            size={round}
                            on={!!me?.camera}
                            label={me?.camera ? t.controls.cameraOff : t.controls.cameraOn}
                            word={t.words.camera}
                            width={share}
                            disabled={!usable}
                            onPress={() => void openCall()?.toggle("camera")}
                        />
                        {me?.camera ? (
                            <RoundButton
                                icon="arrow.triangle.2.circlepath.camera"
                                size={round}
                                label={t.controls.turnCamera}
                                word={t.words.flip}
                                width={share}
                                disabled={!usable}
                                onPress={() => void openCall()?.turnCamera()}
                            />
                        ) : null}
                        {canShareScreen ? (
                            <RoundButton
                                icon={icons.shareScreen}
                                size={round}
                                on={sharing}
                                label={sharing ? t.share.stop : t.share.start}
                                word={sharing ? t.words.stop : t.words.share}
                                width={share}
                                disabled={!connected}
                                onPress={() =>
                                    sharing ? void screenShare.stop() : askToShareScreen()
                                }
                            />
                        ) : null}
                        <RoundButton
                            icon="speaker.wave.2.fill"
                            size={round}
                            label={t.controls.speaker}
                            word={t.words.speaker}
                            width={share}
                            disabled={!usable}
                            onPress={() => void loadedMedia()?.chooseSpeaker()}
                        />
                        <RoundButton
                            icon={me?.handUp ? "hand.raised.fill" : "face.smiling"}
                            emoji={me?.reaction}
                            size={round}
                            on={!!me?.handUp}
                            open={reacting && canReact}
                            label={t.signals.react}
                            word={t.words.react}
                            width={share}
                            disabled={!canReact}
                            onPress={() => setReacting(!reacting)}
                        />
                    </>
                )}
                <RoundButton
                    danger
                    icon="phone.down.fill"
                    size={round}
                    label={t.controls.leave}
                    word={t.words.leave}
                    width={share}
                    onPress={() => openCall()?.leave()}
                />
            </View>
            {reacting && canReact ? (
                <ReactTray
                    bottom={below + ROUND + WORD_ROOM + GAP}
                    handUp={!!me?.handUp}
                    onClose={() => setReacting(false)}
                />
            ) : null}
        </View>
    );
}

function BarButton({
    icon,
    dot,
    label,
    onPress,
}: {
    icon: ComponentProps<typeof SymbolView>["name"];
    /** Something new is behind it. */
    dot?: boolean;
    label: string;
    onPress: () => void;
}) {
    return (
        <Press
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            style={{
                width: MIN_TOUCH,
                height: MIN_TOUCH,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <SymbolView name={icon} tintColor={colors.text} size={20} weight="semibold" />
            {dot ? (
                <View
                    testID="new-messages"
                    style={{
                        position: "absolute",
                        top: 9,
                        end: 7,
                        width: 10,
                        height: 10,
                        borderRadius: radius.full,
                        borderWidth: 2,
                        borderColor: colors.background,
                        backgroundColor: colors.accent,
                    }}
                />
            ) : null}
        </Press>
    );
}

/** One line under the name: how the call stands, or how long it runs. */
function Standing() {
    const t = useMessages().huddle.messages;
    const call = useCall();
    const now = useEverySecond();
    if (!call) return null;
    const time = call.joinedAt === null ? "" : timeOf(now - call.joinedAt);
    const ringing = call.ringingUntil !== null && call.phase === "connected";
    const text =
        call.phase === "connecting"
            ? t.connecting
            : call.phase === "reconnecting" || (call.phase === "lost" && !call.retriesStopped)
              ? t.lost
              : call.phase === "lost"
                ? t.lostStopped
                : ringing && now < call.ringingUntil!
                  ? format(t.ringing, { name: call.chatName })
                  : ringing
                    ? format(t.noAnswer, { name: call.chatName })
                    : call.phase === "moved"
                      ? ""
                      : time;
    return (
        <ThemedText
            variant="secondary"
            numberOfLines={2}
            maxFontSizeMultiplier={1.6}
            accessibilityLabel={text === time && time ? format(t.time, { time }) : text}
            style={{ fontVariant: ["tabular-nums"], textAlign: "center" }}
        >
            {text}
        </ThemedText>
    );
}

/** What the person should know, each with the one thing to do about it. */
function Notices() {
    const t = useMessages().huddle;
    const call = useCall();
    const now = useEverySecond();
    if (!call) return null;
    const { problem, phase, aloneSince } = call;
    const waits = call.ringingUntil !== null && now < call.ringingUntil;
    const minutes =
        aloneSince === null
            ? 0
            : Math.max(1, Math.ceil((aloneSince + ALONE_ENDS_MS - now) / 60e3));
    return (
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.md }}>
            {call.people.some((person) => person.isMe && person.screen) ? (
                <Told
                    icon={icons.shareScreen}
                    text={t.share.on}
                    action={t.share.stop}
                    onPress={() => void screenShare.stop()}
                />
            ) : null}
            {problem ? (
                <Told
                    icon={problem.device === "camera" ? "video.slash.fill" : "mic.slash.fill"}
                    text={t.problems[problem.device][problem.trouble]}
                    action={
                        problem.trouble === "blocked" ? t.messages.settings : t.messages.tryAgain
                    }
                    onPress={() =>
                        problem.trouble === "blocked"
                            ? void Linking.openSettings()
                            : void openCall()?.toggle(problem.device)
                    }
                />
            ) : null}
            {phase === "lost" && call.retriesStopped ? (
                <Told
                    icon="wifi.slash"
                    text={t.messages.lostStopped}
                    action={t.messages.rejoin}
                    onPress={() => openCall()?.rejoin()}
                />
            ) : phase === "connected" && aloneSince !== null && !waits ? (
                <Told
                    icon="person.fill"
                    text={format(t.messages.alone, { minutes })}
                    action={t.messages.stay}
                    onPress={() => void openCall()?.stay()}
                />
            ) : null}
        </View>
    );
}

/** Nobody is heard or seen here any more, so the way back stands where the faces were. */
function Moved() {
    const t = useMessages().huddle.messages;
    return (
        <ScrollView
            alwaysBounceVertical={false}
            contentContainerStyle={{
                flexGrow: 1,
                alignItems: "center",
                justifyContent: "center",
                gap: spacing.md,
            }}
        >
            <LineSymbol
                name="iphone.and.arrow.forward"
                tintColor={colors.textSecondary}
                size={48}
            />
            <ThemedText variant="headline" style={{ textAlign: "center" }}>
                {t.moved}
            </ThemedText>
            <Button variant="primary" title={t.moveHere} onPress={() => openCall()?.rejoin()} />
        </ScrollView>
    );
}

function Told({
    icon,
    text,
    action,
    onPress,
}: {
    icon: ComponentProps<typeof LineSymbol>["name"];
    text: string;
    action: string;
    onPress: () => void;
}) {
    const large = useLargeText();
    return (
        <View
            style={{
                flexDirection: large ? "column" : "row",
                alignItems: large ? "stretch" : "center",
                gap: spacing.sm,
                paddingVertical: spacing.sm,
                paddingStart: spacing.md,
                paddingEnd: spacing.sm,
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <View
                accessible
                accessibilityLiveRegion="polite"
                style={{
                    flex: large ? undefined : 1,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: spacing.sm,
                }}
            >
                <LineSymbol name={icon} tintColor={colors.textSecondary} size={20} />
                <ThemedText variant="callout" style={{ flex: 1 }}>
                    {text}
                </ThemedText>
            </View>
            <Button small variant="link" title={action} onPress={onPress} />
        </View>
    );
}

function PersonTile({
    person,
    width,
    height,
}: {
    person: CallPerson<Picture>;
    width: number;
    height: number;
}) {
    const { people: t, signals } = useMessages().huddle;
    const Video = loadedMedia()?.HuddleVideo;
    const name = person.isMe ? t.you : (nameOf(person.userId) ?? t.someone);
    const label = [
        person.speaking
            ? format(t.speaking, { name })
            : person.micOn
              ? name
              : format(t.muted, { name }),
        person.handUp && signals.handUp,
    ]
        .filter(Boolean)
        .join(", ");
    const face = Math.min(112, Math.round(Math.min(width, height) * 0.45));
    return (
        <View
            accessible
            accessibilityLabel={label}
            style={{
                width,
                height,
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            {person.camera && Video ? (
                <View style={StyleSheet.absoluteFill}>
                    <Video picture={person.camera} />
                </View>
            ) : (
                <Avatar
                    name={(person.isMe ? nameOf(person.userId) : name) ?? name}
                    userId={person.userId ?? undefined}
                    size={face}
                    onSheet
                />
            )}
            <NameTag name={name} muted={!person.micOn} />
            <SignalMarks person={person} />
            {/* Over the picture, which would hide a border of the tile. */}
            {person.speaking ? (
                <View
                    testID="speaking"
                    pointerEvents="none"
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            borderWidth: 3,
                            borderColor: colors.online,
                            borderRadius: radius.rows,
                            borderCurve: "continuous",
                        },
                    ]}
                />
            ) : null}
        </View>
    );
}

/** What somebody shows of their screen. Two fingers make it larger. */
function ScreenTile({ person, width }: { person: CallPerson<Picture>; width: number }) {
    const t = useMessages().huddle.people;
    const Video = loadedMedia()?.HuddleVideo;
    if (!person.screen) return null;
    const height = Math.round(width * (10 / 16));
    const name = format(t.screenOf, { name: nameOf(person.userId) ?? t.someone });
    return (
        <View
            accessible
            accessibilityLabel={name}
            style={{
                width,
                height,
                overflow: "hidden",
                borderRadius: radius.rows,
                borderCurve: "continuous",
                backgroundColor: colors.fill,
            }}
        >
            <ScrollView
                maximumZoomScale={5}
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ width, height }}
            >
                {Video ? <Video picture={person.screen} /> : null}
            </ScrollView>
            <NameTag name={name} />
        </View>
    );
}

function NameTag({ name, muted }: { name: string; muted?: boolean }) {
    return (
        <View
            pointerEvents="none"
            style={{
                position: "absolute",
                start: spacing.sm,
                bottom: spacing.sm,
                maxWidth: "90%",
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.xs,
                paddingVertical: 3,
                paddingHorizontal: spacing.sm,
                borderRadius: radius.card,
                borderCurve: "continuous",
                backgroundColor: colors.onGlass,
            }}
        >
            {muted ? (
                <SymbolView
                    testID="mark-mic-off"
                    name="mic.slash.fill"
                    tintColor={colors.danger}
                    size={14}
                />
            ) : null}
            <ThemedText
                variant="footnote"
                numberOfLines={1}
                maxFontSizeMultiplier={1.8}
                style={{ flexShrink: 1, fontWeight: "600", color: colors.text }}
            >
                {name}
            </ThemedText>
        </View>
    );
}
