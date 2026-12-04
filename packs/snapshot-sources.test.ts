// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { htmlToText } from "./snapshot-sources.mjs";

describe("htmlToText", () => {
  it("keeps only the <main> content, one line per block", () => {
    const html =
      "<header>Menu</header><main><h1>Titre</h1><p>Un <a href='#'>lien</a> ici.</p></main><footer>Pied</footer>";
    expect(htmlToText(html)).toBe("Titre\nUn lien ici.\n");
  });

  it("drops scripts, styles and navigation inside <main>", () => {
    const html =
      "<main><nav>Aller à</nav><script>x()</script><style>p{}</style><p>Texte</p></main>";
    expect(htmlToText(html)).toBe("Texte\n");
  });

  it("decodes named, numeric and double-encoded entities to NFC text", () => {
    const html =
      "<main><p>d&eacute;m&eacute;nager &amp;agrave; Lausanne &#8211; fran&ccedil;ais&nbsp;&#x2019;</p></main>";
    const text = htmlToText(html);
    expect(text).toBe("déménager à Lausanne – français ’\n");
    expect(text).toBe(text.normalize("NFC"));
  });
});
