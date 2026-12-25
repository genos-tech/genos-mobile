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
