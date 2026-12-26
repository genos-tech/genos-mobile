/** Texts the simulator job puts in the field with formatting: for its pictures and one check. */
import { RICH } from "@shared/rich";

export const SAMPLE = `${RICH}<html>
<p><b>Release notes</b> for <i>Friday</i>, see <code>v2.3</code></p>
<ul>
<li>Faster search</li>
<li><span style="color: red;">One open bug</span></li>
</ul>
<blockquote>
<p>Ship it after lunch</p>
</blockquote>
</html>`;

/** Every kind the field holds: what is read back must say and look the same. */
export const EVERY_KIND = `${RICH}<html>
<h2>Plan</h2>
<p>a <b>bold</b> <i><u>both</u></i> <s>gone</s> <code>x = 1 &lt; 2 &amp; 3</code></p>
<p><span style="color: red; background-color: yellow;">colored</span> <a href="https://example.com/?a=1&amp;b=2">a link</a></p>
<br>
<ul>
<li>one</li>
<li>two</li>
</ul>
<ol>
<li>first</li>
</ol>
<ul data-type="checkbox">
<li checked>done</li>
<li>not yet</li>
</ul>
<blockquote>
<p>said</p>
<p>and said again</p>
</blockquote>
<codeblock>
<p>const a = 1;</p>
<br>
<p>  return a;</p>
</codeblock>
<p><mention text="@Ben Okafor" indicator="@" kind="mention" userId="1" userName="Ben Okafor">@Ben Okafor</mention> <mention text="#PRJ-5 · The &quot;big&quot; one" indicator="#" kind="hashTask" projectId="1" taskId="5" displayId="PRJ-5" title="The &quot;big&quot; one">#PRJ-5 · The "big" one</mention> <mention text=":party:" indicator=":" kind="customEmoji" name="party" url="https://example.com/p.png">:party:</mention> 😀 日本語</p>
</html>`;

const page = (...lines: string[]) => `${RICH}<html>\n${lines.join("\n")}\n</html>`;
const items = (words: string[]) => words.map((one) => `<li>${one}</li>`).join("\n");

/**
 * For the pictures that show the field next to the sent message: every format, a few at a time so
 * that the field shows all of it. `mix` is the one the simulator job always takes.
 */
export const COMPARED: Record<string, string> = {
    marks: page(
        "<p><b>Bold 太字</b>, <i>italic</i>, <u>underline</u>, <s>struck</s></p>",
        '<p>Code <code>v2.3</code> and <a href="https://example.com">a link</a></p>',
        '<p><span style="background-color: yellow;">yellow</span> <span style="background-color: blue;">blue</span> <span style="color: red;">red</span> <span style="color: green;">green</span></p>',
        '<p><mention text="@Ben Okafor" indicator="@" kind="mention" userId="Ben Okafor" userName="Ben Okafor">@Ben Okafor</mention> <mention text="#KSK-214" indicator="#" kind="hashTask" projectId="1" taskId="1" displayId="KSK-214" title="Opening hours">#KSK-214</mention></p>'
    ),
    lists: page(
        "<ul>",
        items(["Faster search", "オフライン対応"]),
        "</ul>",
        "<ol>",
        items(["Print the signs", "カードを試す"]),
        "</ol>",
        '<ul data-type="checkbox">',
        "<li checked>Signs</li>",
        "<li>Card reader</li>",
        "</ul>"
    ),
    numbers: page(
        "<ol>",
        items(["one", "two", "three", "four", "five", "six", "seven", "八", "九", "十"]),
        "</ol>"
    ),
    blocks: page(
        "<h2>Plan 予定</h2>",
        "<blockquote>",
        "<p>Ship it after lunch</p>",
        "<p>昼食後に出します</p>",
        "</blockquote>",
        "<codeblock>",
        "<p>const n = items.length;</p>",
        "<p>return n; // 件数</p>",
        "</codeblock>"
    ),
    mix: page(
        "<p><b>Release</b> notes, <code>v2.3</code></p>",
        "<ul>",
        items(["Faster search"]),
        "</ul>",
        "<ol>",
        items(["Print the signs", "Test"]),
        "</ol>",
        "<blockquote>",
        "<p>Ship it after lunch</p>",
        "</blockquote>",
        "<codeblock>",
        "<p>return total;</p>",
        "</codeblock>"
    ),
};
