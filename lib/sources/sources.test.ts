// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it, vi } from "vitest";
import { isPublicAddress } from "./address";
import {
  communeSlug,
  officialCommune,
  onSite,
  siteCandidates,
} from "./commune-site";
import {
  fetchCommuneSources,
  MAX_FETCHES,
  type FetchPage,
} from "./commune-sources";
import { createPageCache } from "./page-cache";
import { VD_COMMUNES } from "./vd-communes";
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
    expect(communeSlug("Château-d'Œx")).toBe("chateau-doex");
    expect(communeSlug("La Tour-de-Peilz")).toBe("la-tour-de-peilz");
    expect(siteCandidates("La Tour-de-Peilz").map((u) => u.href)).toEqual([
      "https://www.la-tour-de-peilz.ch/",
      "https://www.latourdepeilz.ch/",
    ]);
    expect(siteCandidates("")).toEqual([]);
    expect(siteCandidates("../../etc")).toEqual([]);
  });

  it("builds a site only for an official Vaud commune", () => {
    expect(VD_COMMUNES).toHaveLength(300);
    expect(officialCommune("yverdon les bains")).toBe("Yverdon-les-Bains");
    expect(officialCommune("Renens")).toBe("Renens (VD)");
    expect(officialCommune("Château-d'Œx")).toBe("Château-d'Oex");
    expect(siteCandidates("Renens").map((u) => u.href)).toEqual([
      "https://www.renens.ch/",
    ]);
    // Any other name would let the caller choose the host.
    for (const name of ["attacker", "Zürich", "evil-example", "Nowhere"]) {
      expect(siteCandidates(name)).toEqual([]);
    }
  });

  it("gives every official commune its own slug", () => {
    const slugs = VD_COMMUNES.map((n) => communeSlug(n));
    expect(slugs.every(Boolean)).toBe(true);
    expect(new Set(slugs).size).toBe(VD_COMMUNES.length);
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

  it("stays linear on hostile pages", () => {
    const n = 200_000;
    const pages = [
      '<a href="x">y'.repeat(n / 13),
      "<script>".repeat(n / 8),
      "<!--".repeat(n / 4),
      "<nav>".repeat(n / 5),
      "<main>".repeat(n / 6),
      "<title>".repeat(n / 7),
      "<".repeat(n),
      "<a ".repeat(n / 3),
    ];
    const started = performance.now();
    for (const page of pages) {
      htmlToText(page);
      pageTitle(page);
      extractLinks(page, new URL("https://www.morges.ch/"));
    }
    // Quadratic before: several seconds per page at this size.
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("ends an unclosed link where the next one opens", () => {
    const links = extractLinks(
      '<a href="/a">Arrivée<a href="/b">Départ</a> <a href="/c">open',
      new URL("https://www.morges.ch/"),
    );
    expect(links.map((l) => [l.url.pathname, l.text])).toEqual([
      ["/a", "Arrivée"],
      ["/b", "Départ"],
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

  const people = [
    l(
      "/depart-de-morges--suissesses",
      "Départ de Morges - Suissesses et Suisses",
    ),
    l(
      "/depart-de-morges--etrangeres",
      "Départ de Morges - Etrangères et Etrangers",
    ),
    l(
      "/arrivee-a-morges--etrangeres",
      "Arrivée à Morges - Etrangères et Etrangers",
    ),
    l("/demenagement-dans-morges", "Déménagement dans Morges"),
    l("/renouvellement-de-permis-b", "Renouvellement de permis B"),
  ];

  it("ranks the pages for leaving first when the commune is left", () => {
    const ranked = rankLinks(people, { role: "from", foreign: true });
    expect(ranked[0]?.url.pathname).toBe("/depart-de-morges--etrangeres");
    expect(ranked.map((x) => x.url.pathname)).not.toContain(
      "/arrivee-a-morges--etrangeres",
    );
  });

  it("ranks the pages for arriving first when the commune is the new home", () => {
    const ranked = rankLinks(people, { role: "to", foreign: true });
    expect(ranked[0]?.url.pathname).toBe("/arrivee-a-morges--etrangeres");
    expect(ranked.map((x) => x.url.pathname)).not.toContain(
      "/depart-de-morges--etrangeres",
    );
  });

  it("prefers the page for the user's nationality group", () => {
    const swiss = rankLinks(people, { role: "from", foreign: false });
    expect(swiss[0]?.url.pathname).toBe("/depart-de-morges--suissesses");
  });

  it("leaves out permit renewals, students and logins", () => {
    expect(
      rankLinks(
        [
          l("/renouvellement-permis-b", "Renouvellement du permis B"),
          l("/etudiants-formalite-sejour", "Etudiant·e·s: annonce d'arrivée"),
          l("/iam-ui-fusion/logout", "Déconnexion"),
        ],
        { role: "to", foreign: true },
      ),
    ).toEqual([]);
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

  it("fetches at most MAX_FETCHES pages per commune", async () => {
    const many: Record<string, string> = {
      "https://www.morges.ch/": Array.from(
        { length: 10 },
        (_, i) =>
          `<a href="/office-de-la-population-${i}">Office de la population ${i}</a>`,
      ).join(""),
    };
    for (let i = 0; i < 10; i++) {
      many[`https://www.morges.ch/office-de-la-population-${i}`] =
        `<p>${words(60)}</p>` +
        Array.from(
          { length: 10 },
          (_, j) => `<a href="/arrivee-${i}-${j}">Arrivée ${j}</a>`,
        ).join("");
    }
    const fetchPage = fakeFetch(many);
    await fetchCommuneSources("Morges", { fetchPage, now });
    const pages = vi
      .mocked(fetchPage)
      .mock.calls.filter(([u]) => !u.pathname.endsWith("robots.txt"));
    expect(pages).toHaveLength(MAX_FETCHES);
  });

  it("says when there is no site", async () => {
    const result = await fetchCommuneSources("Nowhere", {
      fetchPage: fakeFetch({}),
      now,
    });
    expect(result).toMatchObject({ ok: false, reason: "no_site" });
  });
});

describe("createPageCache", () => {
  const page = (body: string) =>
    Promise.resolve({
      url: "u",
      finalUrl: "u",
      status: 200,
      contentType: "text/html",
      body,
    });

  it("expires entries and keeps within its limits", async () => {
    let t = 0;
    const cache = createPageCache({
      ttlMs: 100,
      maxEntries: 2,
      maxChars: 10,
      now: () => t,
    });
    const load = vi.fn(() => page("12345"));
    await cache.get("a", load);
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(1);
    t = 100;
    await cache.get("a", load);
    expect(load).toHaveBeenCalledTimes(2);
    await cache.get("b", () => page("12345"));
    await cache.get("c", () => page("12345"));
    expect(cache.stats()).toEqual({ entries: 2, chars: 10 });
    await cache.get("d", () => page("1234567890X"));
    await Promise.resolve();
    expect(cache.stats().chars).toBeLessThanOrEqual(10);
  });

  it("never keeps a failed fetch", async () => {
    const cache = createPageCache({ ttlMs: 100, maxEntries: 2, maxChars: 10 });
    await expect(
      cache.get("a", () => Promise.reject(new SourceFetchError("network"))),
    ).rejects.toThrow();
    expect(cache.stats().entries).toBe(0);
  });
});
