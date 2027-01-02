/**
 * The message field with formatting: a native text view (react-native-enriched-html). What is in
 * it goes in and out in the form drafts are kept in, so the rest of the app knows nothing of it.
 */
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { I18nManager, useColorScheme, useWindowDimensions, View } from "react-native";
import {
    type EnrichedInputStyle,
    EnrichedTextInput,
    type EnrichedTextInputInstance,
    type HtmlStyle,
    type OnChangeStateEvent,
} from "react-native-enriched-html";

import { ThemedText } from "@/components/themed-text";
import { usePictureOnDevice } from "@/features/emoji/use-emoji";
import { useMessages } from "@/i18n";
import {
    colors,
    type EditorColor,
    editorColors,
    highlightColors,
    iconScaleOf,
    palette,
    radius,
    spacing,
    type,
    wordColors,
} from "@/theme";
import { draftHtml, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import { inlineText } from "@shared/body";
import { nameOf } from "@shared/emoji";
import {
    draftOf,
    draftPlain,
    type NodePart,
    withColorNames,
    withColorValues,
    withEmojiNames,
    withEmojiPictures,
} from "@shared/rich";

export const FORMATS = [
    "bold",
    "italic",
    "underline",
    "strike",
    "code",
    "bullet",
    "number",
    "check",
    "quote",
    "codeBlock",
] as const;

export type Format = (typeof FORMATS)[number];

/** What holds where the cursor is, and what cannot be had there. */
export interface Formats {
    on: ReadonlySet<Format>;
    off: ReadonlySet<Format>;
    words?: EditorColor;
    ground?: EditorColor;
}

export const NO_FORMATS: Formats = { on: new Set(), off: new Set() };

export interface RichHandle {
    focus(): void;
    /** What is in the field, as it is kept and sent. */
    read(): Promise<string>;
    write(draft: string): void;
    insert(text: string): void;
    toggle(format: Format): void;
    color(of: "words" | "ground", name: EditorColor | null): void;
    /** Starts to name somebody, or something. */
    begin(sign: Sign): void;
    /** Marks a part of the words, by where they stand. */
    select(start: number, end: number): void;
    /** Puts what was chosen in place of what was typed. */
    name(part: NodePart): void;
}

export type Sign = "@" | "#";
/** What is being named: the sign it started with and what is typed after it. */
export interface Naming {
    sign: Sign;
    query: string;
}

/** The library's name of each format. */
const NAMES = {
    bold: "bold",
    italic: "italic",
    underline: "underline",
    strike: "strikeThrough",
    code: "inlineCode",
    bullet: "unorderedList",
    number: "orderedList",
    check: "checkboxList",
    quote: "blockQuote",
    codeBlock: "codeBlock",
} as const;

const colorName = (values: typeof wordColors, value: string | undefined) =>
    editorColors.find((name) =>
        [values.light[name], values.dark[name]].some(
            (one) => one.toLowerCase() === value?.toLowerCase()
        )
    );

/**
 * The colors behind words as the field is given them. Its library draws an opaque one at 40%,
 * which all but hides it; one step short of opaque is taken as it is.
 */
const solid = (values: Record<EditorColor, string>) =>
    Object.fromEntries(editorColors.map((name) => [name, `${values[name]}fe`])) as Record<
        EditorColor,
        string
    >;
const GROUNDS = { light: solid(highlightColors.light), dark: solid(highlightColors.dark) };

/**
 * How the field draws what has a format, to look like the sent message (`message-body.tsx`).
 * `scale`: the person's text size. The library grows the letters and their marks by itself, not
 * the room the marks stand in.
 */
export function fieldStyles(values: (typeof palette)["light"], scale: number): HtmlStyle {
    const named = { color: values.accentText, backgroundColor: values.accentSubtle };
    // A "#" name is a link in a sent message, which has no ground behind it.
    const linked = { color: values.accentText, backgroundColor: "transparent" };
    const code = { color: values.text, backgroundColor: values.fieldFill };
    const heading = { fontSize: type.headline.style.fontSize, bold: true };
    // Where the library draws each mark: a bullet from `marginLeft - bulletSize` to `marginLeft`,
    // a number centred on `marginLeft`, a box from `marginLeft`. None may start below 0, or it is
    // cut. The words start at `marginLeft + gapWidth`.
    const list = (marginLeft: number, words: number) => ({
        // eslint-disable-next-line no-restricted-syntax -- the library's own name
        marginLeft,
        gapWidth: words - marginLeft,
    });
    // As large as the "•" of a sent message, measured: 3.3 points at the usual size and 9 at the
    // largest. The dot of that letter grows less than its text does.
    const bullet = 1 + 2.25 * scale;
    // Half the widest number that one column has to hold, "10.".
    const number = 13 * scale;
    return {
        mention: {
            "@": { ...named, textDecorationLine: "none" },
            "#": { ...linked, textDecorationLine: "none" },
            ":": {
                color: values.text,
                backgroundColor: "transparent",
                textDecorationLine: "none",
            },
        },
        a: { color: values.accentText, textDecorationLine: "underline" },
        h1: { fontSize: type.title3.style.fontSize, bold: true },
        h2: heading,
        h3: heading,
        h4: heading,
        h5: heading,
        h6: heading,
        code,
        codeblock: { ...code, borderRadius: radius.card },
        blockquote: {
            borderColor: values.fill2,
            borderWidth: 3,
            gapWidth: 12,
            color: values.textSecondary,
        },
        ul: {
            bulletColor: values.text,
            bulletSize: bullet,
            // Clear of the edge, where a sent message has its dot.
            ...list(bullet + 2 * scale, 8 * scale + spacing.sm),
        },
        ol: { markerColor: values.text, ...list(number, 2 * number + spacing.sm) },
        // As large as the square of a sent message (a symbol of size 20 draws about 16), which
        // also keeps two boxes apart. The words start where they do there.
        ulCheckbox: {
            boxColor: values.accentText,
            boxSize: 16 * iconScaleOf(scale),
            // eslint-disable-next-line no-restricted-syntax -- the library's own name
            marginLeft: 2,
            gapWidth: spacing.sm + 2,
        },
    };
}

function formatsOf(state: OnChangeStateEvent): Formats {
    return {
        on: new Set(FORMATS.filter((format) => state[NAMES[format]].isActive)),
        off: new Set(FORMATS.filter((format) => state[NAMES[format]].isBlocking)),
        words: colorName(wordColors, state.customStyle?.foregroundColor),
        ground: colorName(GROUNDS, state.customStyle?.backgroundColor),
    };
}

/**
 * What each picture in a field stands for, so that the words keep the emoji's name. One for all
 * fields: a picture copied from one chat's field can be pasted into another's.
 */
const stands = new Map<string, string>();

const isSign = (sign: string): sign is Sign => sign === "@" || sign === "#";

/** ":" is here so that a team's emoji keeps its look. */
const SIGNS = ["@", "#", ":"];

export function RichField({
    ref,
    draft,
    people,
    pictures,
    placeholder,
    label,
    autoFocus,
    style,
    onText,
    onDraft,
    onNaming,
    onFormats,
    onSelected,
    onFocus,
    onBlur,
}: {
    ref: Ref<RichHandle>;
    /** What it starts with. */
    draft: string;
    /** Who and which team emoji a plain draft may name. */
    people: Person[];
    pictures: NamedPicture[];
    placeholder: string;
    label: string;
    autoFocus?: boolean;
    style?: EnrichedInputStyle;
    /** The words alone, on every change. */
    onText: (text: string) => void;
    onDraft: (draft: string) => void;
    /** Null when nothing is being named. */
    onNaming: (naming: Naming | null) => void;
    onFormats: (formats: Formats) => void;
    /** Words are marked, or no longer. */
    onSelected?: (selected: boolean) => void;
    onFocus: () => void;
    onBlur: () => void;
}) {
    const t = useMessages();
    const scheme = useColorScheme() === "dark" ? "dark" : "light";
    const values = palette[scheme];
    const { fontScale } = useWindowDimensions();
    const field = useRef<EnrichedTextInputInstance>(null);
    const pictureOf = usePictureOnDevice();
    // As large as in the sent message (`emoji-text.tsx`).
    const side = Math.round(Number(type.body.style.fontSize) * 1.15 * fontScale);

    const toField = (kept: string) =>
        withEmojiPictures(
            withColorValues(
                draftHtml(kept, people, pictures, t.chats.row.refs),
                wordColors[scheme],
                GROUNDS[scheme]
            ),
            pictureOf,
            side,
            stands
        );
    const kept = (html: string) =>
        draftOf(
            withColorNames(
                withEmojiNames(html, stands),
                [wordColors.light, wordColors.dark],
                [GROUNDS.light, GROUNDS.dark]
            )
        );
    // The field takes this once: afterwards it is written to.
    const [first] = useState(() => toField(draft));
    /** The words as they are now, for VoiceOver. */
    const [words, setWords] = useState(() => draftPlain(draft));
    /** Nothing at all in the field: where the library would show its hint. */
    const [bare, setBare] = useState(() => !draftPlain(draft));
    // Right to left, the library's hint lands beside the field, where nobody sees it (MIP-4057).
    const ownHint = I18nManager.isRTL;

    useImperativeHandle(ref, () => {
        const toggles: Record<Format, (on: EnrichedTextInputInstance) => void> = {
            bold: (on) => on.toggleBold(),
            italic: (on) => on.toggleItalic(),
            underline: (on) => on.toggleUnderline(),
            strike: (on) => on.toggleStrikeThrough(),
            code: (on) => on.toggleInlineCode(),
            bullet: (on) => on.toggleUnorderedList(),
            number: (on) => on.toggleOrderedList(),
            check: (on) => on.toggleCheckboxList(false),
            quote: (on) => on.toggleBlockQuote(),
            codeBlock: (on) => on.toggleCodeBlock(),
        };
        return {
            focus: () => field.current?.focus(),
            read: async () => kept((await field.current?.getHTML()) ?? ""),
            write: (next) => {
                setBare(!draftPlain(next));
                field.current?.setValue(toField(next));
            },
            // The library has no command for plain words; a name that is not one of a person's
            // is read back as the words it shows.
            insert: (text) => {
                const emoji = pictures.find((one) => one.name === nameOf(text));
                const picture = emoji ? pictureOf(emoji.url) : null;
                if (!picture) return field.current?.setMention(":", text);
                // As the draft names it, so that it is a picture again when the draft is opened.
                const named = draftHtml(text, [], pictures, t.chats.row.refs);
                stands.set(picture, /<mention\b[^>]*>[^<]*<\/mention>/.exec(named)?.[0] ?? text);
                field.current?.setImage(picture, side, side);
            },
            toggle: (format) => field.current && toggles[format](field.current),
            color: (of, name) => {
                const set = of === "words" ? wordColors : GROUNDS;
                field.current?.setStyle({
                    [of === "words" ? "foregroundColor" : "backgroundColor"]: name
                        ? set[scheme][name]
                        : null,
                });
            },
            begin: (sign) => field.current?.startMention(sign),
            select: (start, end) => field.current?.setSelection(start, end),
            name: (part) =>
                field.current?.setMention(
                    part.type.startsWith("hash") ? "#" : "@",
                    inlineText(part, t.chats.row.refs),
                    { kind: part.type, ...part.props }
                ),
        };
    });

    const input = (
        <EnrichedTextInput
            ref={field}
            defaultValue={first}
            placeholder={ownHint ? "" : placeholder}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={label}
            // The library's own view takes VoiceOver's focus and has no value, so what is typed
            // would not be read back (react-native-enriched-html issue 935). Without the marks
            // it keeps for pictures and empty lines.
            accessibilityValue={{ text: words.replace(/[\u200B\uFFFC]/g, "") }}
            autoFocus={autoFocus}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            mentionIndicators={SIGNS}
            htmlStyle={fieldStyles(values, fontScale)}
            style={{
                color: colors.text,
                fontSize: type.body.style.fontSize,
                paddingVertical: spacing.sm + 3,
                paddingStart: spacing.md,
                ...style,
                // In a row, the box around it takes the room.
                ...(ownHint && { flex: undefined }),
            }}
            onChangeText={({ nativeEvent }) => {
                setBare(!nativeEvent.value);
                onText(nativeEvent.value);
            }}
            onChangeHtml={({ nativeEvent }) => {
                const next = kept(nativeEvent.value);
                // From the draft, where a team emoji has its name and not only its picture.
                setWords(draftPlain(next));
                onDraft(next);
            }}
            onChangeState={({ nativeEvent }) => onFormats(formatsOf(nativeEvent))}
            onChangeSelection={({ nativeEvent }) =>
                onSelected?.(nativeEvent.start !== nativeEvent.end)
            }
            onStartMention={(sign) => {
                if (isSign(sign)) onNaming({ sign, query: "" });
            }}
            onChangeMention={({ indicator, text }) => {
                if (isSign(indicator)) onNaming({ sign: indicator, query: text });
            }}
            onEndMention={(sign) => {
                if (isSign(sign)) onNaming(null);
            }}
            onFocus={onFocus}
            onBlur={onBlur}
        />
    );
    if (!ownHint) return input;
    return (
        <View style={{ flex: style?.flex }}>
            {input}
            {bare ? (
                <View
                    pointerEvents="none"
                    // The field is named: the hint is for the eye.
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{
                        position: "absolute",
                        top: Number(style?.paddingTop ?? spacing.sm + 3),
                        start: spacing.md,
                        end: Number(style?.paddingEnd ?? spacing.md),
                        // The side the words start on.
                        alignItems: "flex-start",
                    }}
                >
                    <ThemedText numberOfLines={1} style={{ color: colors.textSecondary }}>
                        {placeholder}
                    </ThemedText>
                </View>
            ) : null}
        </View>
    );
}
