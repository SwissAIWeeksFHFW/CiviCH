// Co-authored-by: Claude Code <noreply@anthropic.com>
// Fetch the official pages listed in packs/<pack>/sources.json and save their
// main text as packs/<pack>/sources/<id>.txt, recording the fetch date and the
// sha256 of the file's bytes. Snapshots are never edited by hand: re-run this
// script to refresh one (AGENTS.md, "Procedure pack authoring").
//
//   node packs/snapshot-sources.mjs vd-moving            # every source
//   node packs/snapshot-sources.mjs vd-moving <id> ...   # only these ids
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BLOCK =
  "address|article|aside|blockquote|br|dd|details|div|dl|dt|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|section|summary|table|tbody|td|th|thead|tr|ul";

const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  middot: "·",
  copy: "©",
  reg: "®",
  deg: "°",
  euro: "€",
  szlig: "ß",
  aelig: "æ",
  AElig: "Æ",
  oelig: "œ",
  OElig: "Œ",
  shy: "",
};

/** Accented letters (&eacute;, &Agrave;, &ccedil;…) as letter + combining mark; NFC later. */
const ACCENTS = {
  acute: "́",
  grave: "̀",
  circ: "̂",
  uml: "̈",
  tilde: "̃",
  cedil: "̧",
  ring: "̊",
};

/** Decode HTML entities, repeating for pages that double-encode them (&amp;eacute;). */
function decodeEntities(s) {
  for (let i = 0; i < 3; i++) {
    const next = decodeOnce(s);
    if (next === s) break;
    s = next;
  }
  return s;
}

function decodeOnce(s) {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code =
        e[1].toLowerCase() === "x"
          ? parseInt(e.slice(2), 16)
          : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    if (e in ENTITIES) return ENTITIES[e];
    if (e.toLowerCase() in ENTITIES) return ENTITIES[e.toLowerCase()];
    const accent = e.match(/^([a-z])(acute|grave|circ|uml|tilde|cedil|ring)$/i);
    if (accent) return (accent[1] + ACCENTS[accent[2]]).normalize("NFC");
    return m;
  });
}

/** Main text of an HTML page: one line per block, inline markup removed. */
export function htmlToText(html) {
  const main = html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i)?.[1] ?? html;
  const text = main
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|nav|template|button)\b[\s\S]*?<\/\1>/gi,
      " ",
    )
    .replace(new RegExp(`</?(?:${BLOCK})\\b[^>]*>`, "gi"), "\n")
    .replace(/<[^>]+>/g, "");
  return (
    decodeEntities(text)
      .normalize("NFC")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n") + "\n"
  );
}

async function main() {
  const [packId, ...only] = process.argv.slice(2);
  if (!packId) throw new Error("usage: snapshot-sources.mjs <pack-id> [ids…]");
  const packDir = join(dirname(fileURLToPath(import.meta.url)), packId);
  const listPath = join(packDir, "sources.json");
  const sources = JSON.parse(await readFile(listPath, "utf8"));
  const today = new Date().toISOString().slice(0, 10);
  await mkdir(join(packDir, "sources"), { recursive: true });

  for (const source of sources) {
    if (only.length && !only.includes(source.id)) continue;
    const res = await fetch(source.url, {
      headers: { "User-Agent": "CiviCH source snapshot (hackathon)" },
      redirect: "follow",
    });
    const html = await res.text();
    if (!res.ok || /<title>[^<]*(404|introuvable|not found)/i.test(html)) {
      throw new Error(`${source.id}: ${res.status} for ${source.url}`);
    }
    const text = htmlToText(html);
    if (text.length < 200) throw new Error(`${source.id}: page text too short`);
    source.snapshot = `sources/${source.id}.txt`;
    source.fetched = today;
    source.sha256 = createHash("sha256").update(text, "utf8").digest("hex");
    await writeFile(join(packDir, source.snapshot), text, "utf8");
    console.log(
      `${source.id}: ${text.length} chars, ${source.sha256.slice(0, 12)}`,
    );
  }
  await writeFile(listPath, JSON.stringify(sources, null, 2) + "\n", "utf8");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
