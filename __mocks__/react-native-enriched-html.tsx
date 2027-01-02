/* eslint-disable react-hooks/refs, react-hooks/immutability -- a test stand-in, not an app screen */
/**
 * The native field with formatting, for tests: a plain text input that keeps HTML beside it. What
 * it was told to do is in `commands`. It does not draw or apply a format: only an iPhone does.
 */
import { type Ref, useImperativeHandle, useRef, useState } from "react";
import { TextInput, type ViewStyle } from "react-native";

import { draftPlain, RICH } from "../shared/rich";

export const commands: string[] = [];
/** The latest state of the field, to hand it what only the native side could make. */
export const enriched: { props?: Props; html?: string } = {};

type Props = {
    ref?: Ref<unknown>;
    defaultValue?: string;
    placeholder?: string;
    accessibilityLabel?: string;
    accessibilityValue?: { text: string };
    autoFocus?: boolean;
    style?: ViewStyle;
    onChangeText?: (e: { nativeEvent: { value: string } }) => void;
    onChangeHtml?: (e: { nativeEvent: { value: string } }) => void;
    onChangeState?: (e: { nativeEvent: unknown }) => void;
    onChangeSelection?: (e: { nativeEvent: { start: number; end: number; text: string } }) => void;
    onStartMention?: (indicator: string) => void;
    onChangeMention?: (e: { indicator: string; text: string }) => void;
    onEndMention?: (indicator: string) => void;
    onFocus?: () => void;
    onBlur?: () => void;
};

const escape = (text: string) =>
    text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

const fromText = (text: string) =>
    `<html>\n${text
        .split("\n")
        .map((line) => (line ? `<p>${escape(line)}</p>` : "<br>"))
        .join("\n")}\n</html>`;
const toText = (html: string) => draftPlain(RICH + html);

export function EnrichedTextInput(props: Props) {
    const html = useRef(props.defaultValue ?? "");
    const [text, setText] = useState(() => toText(html.current));
    enriched.props = props;

    const set = (nextHtml: string) => {
        html.current = nextHtml;
        enriched.html = nextHtml;
        const words = toText(nextHtml);
        setText(words);
        props.onChangeText?.({ nativeEvent: { value: words } });
        props.onChangeHtml?.({ nativeEvent: { value: nextHtml } });
        const naming = /(?:^|\s)([@#])([^\s@#]*)$/.exec(words);
        if (naming) props.onChangeMention?.({ indicator: naming[1]!, text: naming[2]! });
        else props.onEndMention?.("@");
    };

    useImperativeHandle(props.ref, () => {
        const note = (name: string) => () => void commands.push(name);
        return {
            focus: () => {
                commands.push("focus");
                props.onFocus?.();
            },
            blur: () => props.onBlur?.(),
            getHTML: () => Promise.resolve(html.current),
            setValue: (value: string) => set(value),
            setStyle: (style: unknown) => void commands.push(`style ${JSON.stringify(style)}`),
            startMention: (sign: string) => {
                set(fromText(`${toText(html.current)}${sign}`));
                props.onStartMention?.(sign);
            },
            setMention: (sign: string, shown: string, attributes: Record<string, string> = {}) => {
                const values = Object.entries(attributes)
                    .map(([name, value]) => ` ${name}="${escape(value)}"`)
                    .join("");
                const mention =
                    `<mention text="${escape(shown)}" indicator="${sign}"${values}>` +
                    `${escape(shown)}</mention>`;
                const inside = html.current || fromText("");
                const query = /[@#]/.test(sign)
                    ? new RegExp(`${sign}[^<@#\\s]*(?=</(p|li)>\\n(</[a-z]+>\\n)*</html>$)`)
                    : null;
                set(
                    query?.test(inside)
                        ? inside.replace(query, `${mention} `)
                        : inside
                              .replace(/<br>\n<\/html>$/, "<p></p>\n</html>")
                              .replace(/(<\/(p|li)>)(?![\s\S]*<\/(p|li)>)/, `${mention} $1`)
                );
            },
            setImage: (src: string, width: number, height: number) => {
                const image = `<img src="${escape(src)}" width="${width}" height="${height}" />`;
                const inside = (html.current || fromText(""))
                    .replace(/<br>\n<\/html>$/, "<p></p>\n</html>")
                    .replace(/(<\/(p|li)>)(?![\s\S]*<\/(p|li)>)/, `${image}$1`);
                set(inside);
            },
            setSelection: (start: number, end: number) =>
                props.onChangeSelection?.({ nativeEvent: { start, end, text: "" } }),
            toggleBold: note("bold"),
            toggleItalic: note("italic"),
            toggleUnderline: note("underline"),
            toggleStrikeThrough: note("strike"),
            toggleInlineCode: note("code"),
            toggleUnorderedList: note("bullet"),
            toggleOrderedList: note("number"),
            toggleCheckboxList: note("check"),
            toggleBlockQuote: note("quote"),
            toggleCodeBlock: note("codeBlock"),
        };
    });

    return (
        <TextInput
            multiline
            value={text}
            onChangeText={(next) => set(fromText(next))}
            placeholder={props.placeholder}
            accessibilityLabel={props.accessibilityLabel}
            accessibilityValue={props.accessibilityValue}
            autoFocus={props.autoFocus}
            style={props.style}
            onFocus={props.onFocus}
            onBlur={props.onBlur}
        />
    );
}
