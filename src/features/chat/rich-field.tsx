/**
 * The message field with formatting: a native text view (react-native-enriched-html). What is in
 * it goes in and out in the form drafts are kept in, so the rest of the app knows nothing of it.
 */
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { useColorScheme } from "react-native";
import {
    type EnrichedInputStyle,
    EnrichedTextInput,
    type EnrichedTextInputInstance,
    type OnChangeStateEvent,
} from "react-native-enriched-html";

import { useMessages } from "@/i18n";
import {
    colors,
    type EditorColor,
    editorColors,
    highlightColors,
    palette,
    spacing,
    type,
    wordColors,
} from "@/theme";
import { draftHtml, type NamedPicture } from "@shared/compose";
import type { Person } from "@shared/mentions";
import { inlineText } from "@shared/body";
import { draftOf, type NodePart, withColorNames, withColorValues } from "@shared/rich";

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

function formatsOf(state: OnChangeStateEvent): Formats {
    return {
        on: new Set(FORMATS.filter((format) => state[NAMES[format]].isActive)),
        off: new Set(FORMATS.filter((format) => state[NAMES[format]].isBlocking)),
        words: colorName(wordColors, state.customStyle?.foregroundColor),
        ground: colorName(highlightColors, state.customStyle?.backgroundColor),
    };
}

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
    onFocus: () => void;
    onBlur: () => void;
}) {
    const t = useMessages();
    const scheme = useColorScheme() === "dark" ? "dark" : "light";
    const values = palette[scheme];
    const field = useRef<EnrichedTextInputInstance>(null);

    const toField = (kept: string) =>
        withColorValues(
            draftHtml(kept, people, pictures, t.chats.row.refs),
            wordColors[scheme],
            highlightColors[scheme]
        );
    const kept = (html: string) =>
        draftOf(
            withColorNames(
                html,
                [wordColors.light, wordColors.dark],
                [highlightColors.light, highlightColors.dark]
            )
        );
    // The field takes this once: afterwards it is written to.
    const [first] = useState(() => toField(draft));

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
            write: (next) => field.current?.setValue(toField(next)),
            // The library has no command for plain words; a name that is not one of a person's
            // is read back as the words it shows.
            insert: (text) => field.current?.setMention(":", text),
            toggle: (format) => field.current && toggles[format](field.current),
            color: (of, name) => {
                const set = of === "words" ? wordColors : highlightColors;
                field.current?.setStyle({
                    [of === "words" ? "foregroundColor" : "backgroundColor"]: name
                        ? set[scheme][name]
                        : null,
                });
            },
            begin: (sign) => field.current?.startMention(sign),
            name: (part) =>
                field.current?.setMention(
                    part.type.startsWith("hash") ? "#" : "@",
                    inlineText(part, t.chats.row.refs),
                    { kind: part.type, ...part.props }
                ),
        };
    });

    const named = { color: values.accentText, backgroundColor: values.accentSubtle };
    return (
        <EnrichedTextInput
            ref={field}
            defaultValue={first}
            placeholder={placeholder}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={label}
            autoFocus={autoFocus}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            mentionIndicators={SIGNS}
            htmlStyle={{
                mention: {
                    "@": { ...named, textDecorationLine: "none" },
                    "#": { ...named, textDecorationLine: "none" },
                    ":": {
                        color: values.text,
                        backgroundColor: "transparent",
                        textDecorationLine: "none",
                    },
                },
                a: { color: values.accentText, textDecorationLine: "underline" },
                code: { color: values.text, backgroundColor: values.fill2 },
                codeblock: { color: values.text, backgroundColor: values.fill2, borderRadius: 8 },
                blockquote: {
                    borderColor: values.fill2,
                    borderWidth: 3,
                    gapWidth: 9,
                    color: values.textSecondary,
                },
                // eslint-disable-next-line no-restricted-syntax -- the library's own name
                ul: { bulletColor: values.text, marginLeft: 4, gapWidth: 8 },
                // eslint-disable-next-line no-restricted-syntax -- the library's own name
                ol: { markerColor: values.text, marginLeft: 4, gapWidth: 8 },
                ulCheckbox: {
                    boxColor: values.accentText,
                    boxSize: 18,
                    // eslint-disable-next-line no-restricted-syntax -- the library's own name
                    marginLeft: 4,
                    gapWidth: 8,
                },
            }}
            style={{
                color: colors.text,
                fontSize: type.body.style.fontSize,
                paddingVertical: spacing.sm + 3,
                paddingStart: spacing.md,
                ...style,
            }}
            onChangeText={({ nativeEvent }) => onText(nativeEvent.value)}
            onChangeHtml={({ nativeEvent }) => onDraft(kept(nativeEvent.value))}
            onChangeState={({ nativeEvent }) => onFormats(formatsOf(nativeEvent))}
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
}
