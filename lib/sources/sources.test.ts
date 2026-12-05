// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import { isPublicAddress } from "./address";
import { communeSlug, onSite, siteCandidates } from "./commune-site";
import { fetchCommuneSources, type FetchPage } from "./commune-sources";
import { decodeEntities, extractLinks, htmlToText, pageTitle } from "./html";
import { rankLinks } from "./rank-links";
import { parseRobots } from "./robots";
import {
  checkedLookup,
  isAllowedUrl,
  safeFetch,
  SourceFetchError,
  type RawResponse,
} from "./safe-fetch";

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:8.8.8.8",
    "64:ff9b::7f00:1",
    "not an ip",
  ])("refuses %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["193.200.220.234", "195.15.208.237", "2001:1600:13:100::1"])(
    "accepts public %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});

describe("commune site", () => {
  it("turns official names into hosts", () => {
    expect(communeSlug("Yverdon-les-Bains")).toBe("yverdon-les-bains");
    expect(communeSlug("Château-d'Œx")).toBe("chateau-dx");
    expect(communeSlug("La Tour-de-Peilz")).toBe("la-tour-de-peilz");
    expect(siteCandidates("La Tour-de-Peilz").map((u) => u.href)).toEqual([
      "https://www.la-tour-de-peilz.ch/",
      "https://www.latourdepeilz.ch/",
    ]);
    expect(siteCandidates("")).toEqual([]);
    expect(siteCandidates("../../etc")).toEqual(
      ["https://www.etc.ch/"].map((h) => new URL(h)),
    );
  });

  it("keeps hosts to the commune's domain", () => {
    expect(onSite("www.lausanne.ch", "lausanne.ch")).toBe(true);
    expect(onSite("map.lausanne.ch", "lausanne.ch")).toBe(true);
    expect(onSite("evillausanne.ch", "lausanne.ch")).toBe(false);
    expect(onSite("lausanne.ch.evil.com", "lausanne.ch")).toBe(false);
  });
});

describe("isAllowedUrl", () => {
  it.each([
    ["https://www.morges.ch/a", true],
    ["http://www.morges.ch/a", false],
    ["https://www.morges.com/a", false],
    ["https://127.0.0.1/a", false],
    ["https://www.morges.ch:8443/a", false],
    ["https://user:pw@www.morges.ch/a", false],
    ["file:///etc/passwd", false],
  ])("%s → %s", (url, ok) => {
    expect(isAllowedUrl(new URL(url))).toBe(ok);
  });
});

describe("checkedLookup", () => {
  type Addr = { address: string; family: number };
  const fakeDns = (addresses: Addr[]) =>
    ((_h: string, _o: unknown, cb: (e: null, a: Addr[]) => void) =>
      cb(null, addresses)) as never;
  const run = (addresses: Addr[], all = false) =>
    new Promise<unknown>((resolve, reject) =>
      checkedLookup(fakeDns(addresses))("x.ch", { all }, (err, address) =>
        err ? reject(err) : resolve(address),
      ),
    );

  it("connects only when every address is public", async () => {
    await expect(
      run([{ address: "193.200.220.234", family: 4 }]),
    ).resolves.toBe("193.200.220.234");
    await expect(
      run([
        { address: "193.200.220.234", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ]),
    ).rejects.toMatchObject({ code: "blocked_address" });
  });
});

describe("safeFetch", () => {
  const page = (body: string): RawResponse => ({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body,
  });
  const redirect = (location: string): RawResponse => ({
    status: 302,
    location,
    contentType: "",
    body: "",
  });
  const onMorges = (h: string) => onSite(h, "morges.ch");

  it("follows redirects on the commune's site", async () => {
    const transport = vi
      .fn()
      .mockResolvedValueOnce(redirect("/fr/accueil"))
      .mockResolvedValueOnce(page("<p>ok</p>"));
    const res = await safeFetch(new URL("https://www.morges.ch/"), {
      transport,
      allowHost: onMorges,
    });
    expect(res.finalUrl).toBe("https://www.morges.ch/fr/accueil");
  });

  it.each([
    "https://evil.example.com/",
    "http://www.morges.ch/",
    "https://www.lausanne.ch/",
    "https://127.0.0.1/",
  ])("refuses a redirect to %s", async (target) => {
    const transport = vi.fn().mockResolvedValueOnce(redirect(target));
    await expect(
      safeFetch(new URL("https://www.morges.ch/"), {
        transport,
        allowHost: onMorges,
      }),
    ).rejects.toMatchObject({ code: "blocked_url" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("stops after three redirects", async () => {
    const transport = vi.fn().mockResolvedValue(redirect("/again"));
    await expect(
      safeFetch(new URL("https://www.morges.ch/"), {
        transport,
        allowHost: onMorges,
      }),
    ).rejects.toBeInstanceOf(SourceFetchError);
    expect(transport).toHaveBeenCalledTimes(4);
  });

  it("never puts the URL in the error", async () => {
    const transport = vi.fn().mockResolvedValue({ ...page(""), status: 404 });
    const err = await safeFetch(new URL("https://www.morges.ch/secret"), {
      transport,
      allowHost: onMorges,
    }).catch((e: Error) => e);
    expect(String(err)).not.toContain("morges");
  });
});

describe("html", () => {
  const html = `<html><head><title>Arrivée &amp; départ</title>
    <script>var x = "<p>no</p>";</script></head><body>
    <nav><a href="/menu">Menu</a></nav>
    <main><h1>Annonce d&#39;arriv&eacute;e</h1>
    <p>Vous devez annoncer votre arrivée dans les 8&nbsp;jours.</p>
    <ul><li>Passeport</li><li>Bail</li></ul>
    <a href="/office-de-la-population#top">Office de la population</a>
    <a href="mailto:x@y.ch">Mail</a>
    <a href="https://www.morges.ch/doc.pdf">PDF</a>
    ${"<p>filler text</p>".repeat(40)}
    </main><footer>© Ville</footer></body></html>`;

  it("extracts readable text without scripts, menus or footers", () => {
    const text = htmlToText(html);
    expect(text).toContain("Annonce d'arrivée");
    expect(text).toContain(
      "Vous devez annoncer votre arrivée dans les 8 jours.",
    );
    expect(text).toContain("- Passeport");
    expect(text).not.toContain("var x");
    expect(text).not.toContain("Menu");
    expect(text).not.toContain("© Ville");
  });

  it("reads the title and links", () => {
    expect(pageTitle(html)).toBe("Arrivée & départ");
    const links = extractLinks(html, new URL("https://www.morges.ch/a/b"));
    expect(links.map((l) => l.url.href)).toEqual([
      "https://www.morges.ch/menu",
      "https://www.morges.ch/office-de-la-population",
      "https://www.morges.ch/doc.pdf",
    ]);
  });

  it("decodes entities", () => {
    expect(decodeEntities("&laquo;&#233;&#xE8;&unknown;&raquo;")).toBe(
      "«éè&unknown;»",
    );
  });
});

describe("rankLinks", () => {
  const l = (path: string, text: string) => ({
    url: new URL(`https://www.morges.ch${path}`),
    text,
  });

  it("puts arrival and the population office first, drops the rest", () => {
    const ranked = rankLinks([
      l("/agenda", "Agenda"),
      l("/office-de-la-population", "Office de la population"),
      l("/annonce-d-arrivee", "Annonce d'arrivée"),
      l("/doc.pdf", "Formulaire d'arrivée"),
      l("/piscine", "Piscine"),
      l("/chiens", "Chiens"),
    ]).map((x) => x.url.pathname);
    expect(ranked).toEqual([
      "/office-de-la-population",
      "/annonce-d-arrivee",
      "/chiens",
    ]);
  });
});

describe("parseRobots", () => {
  it("applies the * group, longest match wins", () => {
    const robots = parseRobots(
      "User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.pdf$\n",
    );
    expect(robots.allows("/admin/x")).toBe(false);
    expect(robots.allows("/admin/public/x")).toBe(true);
    expect(robots.allows("/doc.pdf")).toBe(false);
    expect(robots.allows("/office")).toBe(true);
  });

  it("prefers a group naming CiviCH", () => {
    const robots = parseRobots(
      "User-agent: *\nDisallow: /\n\nUser-agent: CiviCH\nDisallow: /private\n",
    );
    expect(robots.allows("/office")).toBe(true);
    expect(robots.allows("/private")).toBe(false);
  });
});

describe("fetchCommuneSources", () => {
  const words = (n: number) => Array.from({ length: n }, () => "mot").join(" ");
  const site: Record<string, string> = {
    "https://www.morges.ch/": `<a href="/office-de-la-population">Office de la population</a><a href="/agenda">Agenda</a><a href="https://evil.example.com/arrivee">Arrivée</a>`,
    "https://www.morges.ch/office-de-la-population": `<title>Office</title><p>Office ${words(60)}</p><a href="/office-de-la-population/arrivee">Annonce d'arrivée</a>`,
    "https://www.morges.ch/office-de-la-population/arrivee": `<title>Arrivée</title><p>Annoncez votre arrivée dans les 8 jours. ${words(60)}</p>`,
  };
  const fakeFetch = (pages: Record<string, string>): FetchPage =>
    vi.fn(async (url: URL, allowHost: (h: string) => boolean) => {
      if (!allowHost(url.hostname)) throw new SourceFetchError("blocked_url");
      const body = pages[url.href];
      if (body === undefined) throw new SourceFetchError("http_error");
      return {
        url: url.href,
        finalUrl: url.href,
        status: 200,
        contentType: "text/html",
        body,
      };
    });
  const now = () => new Date("2026-12-05T10:00:00Z");

  it("reads the population office and the page below it", async () => {
    const fetchPage = fakeFetch(site);
    const result = await fetchCommuneSources("Morges", { fetchPage, now });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pages.map((p) => [p.id, p.url])).toEqual([
      ["morges-web-1", "https://www.morges.ch/office-de-la-population"],
      ["morges-web-2", "https://www.morges.ch/office-de-la-population/arrivee"],
    ]);
    expect(result.pages[1]?.text).toContain("dans les 8 jours");
    expect(result.pages[1]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.pages[0]?.fetched).toBe("2026-12-05T10:00:00.000Z");
    // Never another site, never the agenda.
    const asked = vi.mocked(fetchPage).mock.calls.map(([u]) => u.href);
    expect(asked.some((u) => u.includes("evil") || u.includes("agenda"))).toBe(
      false,
    );
  });

  it("respects robots.txt", async () => {
    const result = await fetchCommuneSources("Morges", {
      fetchPage: fakeFetch({
        ...site,
        "https://www.morges.ch/robots.txt": "User-agent: *\nDisallow: /",
      }),
      now,
    });
    expect(result).toEqual({
      ok: false,
      commune: "Morges",
      reason: "blocked_by_robots",
    });
  });

  it("says when a site has nothing readable", async () => {
    const result = await fetchCommuneSources("Morges", {
      fetchPage: fakeFetch({ "https://www.morges.ch/": "<div id=app></div>" }),
      now,
    });
    expect(result).toMatchObject({ ok: false, reason: "unreadable" });
  });

  it("says when there is no site", async () => {
    const result = await fetchCommuneSources("Nowhere", {
      fetchPage: fakeFetch({}),
      now,
    });
    expect(result).toMatchObject({ ok: false, reason: "no_site" });
  });
});
