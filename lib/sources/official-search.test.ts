// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { FetchPage } from "./commune-sources";
import {
  createOfficialSearch,
  MAX_WEB_PAGES,
  sitemapUrls,
  slugWords,
} from "./official-search";
import { SourceFetchError } from "./safe-fetch";

const words = (n: number, word = "information") =>
  Array.from({ length: n }, () => word).join(" ");

const html = (title: string, body: string, links: string[] = []) =>
  `<html><head><title>${title}</title></head><body><main><p>${body}</p>${links
    .map((l) => `<a href="${l}">${l}</a>`)
    .join("")}</main></body></html>`;

/** A fake web: URL → page body (or robots.txt / sitemap text). */
function fakeWeb(pages: Record<string, string>) {
  const fetched: string[] = [];
  const fetchPage: FetchPage = async (url) => {
    fetched.push(url.href);
    const body = pages[url.href];
    if (body === undefined) throw new SourceFetchError("http_error");
    return {
      url: url.href,
      finalUrl: url.href,
      status: 200,
      contentType: url.pathname.endsWith(".xml")
        ? "application/xml"
        : "text/html",
      body,
    };
  };
  return { fetchPage, fetched };
}

const sitemap = (urls: string[]) =>
  `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;

const birth =
  "https://www.ch.ch/fr/famille-et-partenariat/grossesse-et-naissance/annonce-de-naissance/";
const dogs = "https://www.ch.ch/fr/animaux/chiens/";

describe("slugWords and sitemapUrls", () => {
  it("turns a URL path into words", () => {
    expect(slugWords(new URL(birth))).toBe(
      "famille et partenariat grossesse et naissance annonce de naissance",
    );
  });

  it("reads the <loc> URLs of a sitemap, entities decoded", () => {
    expect(
      sitemapUrls(
        sitemap([
          "https://www.ch.ch/fr/a/?x=1&amp;y=2",
          "https://www.ch.ch/fr/b/",
        ]),
      ).map((u) => u.href),
    ).toEqual(["https://www.ch.ch/fr/a/?x=1&y=2", "https://www.ch.ch/fr/b/"]);
  });
});

describe("createOfficialSearch", () => {
  const base = {
    "https://www.ch.ch/robots.txt": "User-agent: *\nDisallow:",
    "https://www.ch.ch/sitemap.xml": sitemap([
      birth,
      dogs,
      "https://www.ch.ch/de/familie/geburt/",
    ]),
    [birth]: html("Annonce de naissance", words(80, "naissance")),
    [dogs]: html("Chiens", words(80, "chien")),
  };

  it("reads the sitemap pages whose slug matches, and no others", async () => {
    const web = fakeWeb(base);
    const search = createOfficialSearch({
      fetchPage: web.fetchPage,
      now: () => new Date("2026-12-05T10:00:00Z"),
    });
    const pages = await search.search(["annonce de naissance"]);
    expect(pages.map((p) => p.url)).toEqual([birth]);
    expect(pages[0]).toMatchObject({
      id: "web-1",
      title: "Annonce de naissance",
      origin: "web",
      fetched: "2026-12-05T10:00:00.000Z",
    });
    expect(pages[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(web.fetched).not.toContain(dogs);
    // German pages are not candidates.
    expect(web.fetched.some((u) => u.includes("/de/"))).toBe(false);
  });

  it("obeys robots.txt", async () => {
    const web = fakeWeb({
      ...base,
      "https://www.ch.ch/robots.txt":
        "User-agent: *\nDisallow: /fr/famille-et-partenariat/",
    });
    const search = createOfficialSearch({
      fetchPage: web.fetchPage,
      now: () => new Date(),
    });
    expect(await search.search(["annonce de naissance"])).toEqual([]);
    expect(web.fetched).not.toContain(birth);
  });

  it("skips pages we already hold and pages with too little text", async () => {
    const thin = "https://www.ch.ch/fr/naissance-courte/";
    const web = fakeWeb({
      ...base,
      "https://www.ch.ch/sitemap.xml": sitemap([birth, thin]),
      [thin]: html("Naissance", "Trop court."),
    });
    const search = createOfficialSearch({
      fetchPage: web.fetchPage,
      now: () => new Date(),
    });
    expect(
      await search.search(["naissance"], { exclude: [birth.slice(0, -1)] }),
    ).toEqual([]);
    expect(web.fetched).not.toContain(birth);
  });

  it("walks vd.ch from its theme hubs to a matching page", async () => {
    const leaf = "https://www.vd.ch/population/etat-civil/naissance";
    const web = fakeWeb({
      ...base,
      "https://www.ch.ch/sitemap.xml": sitemap([]),
      "https://www.vd.ch/robots.txt": "User-agent: *\nAllow: /",
      "https://www.vd.ch/": html("Vaud", "Accueil", [
        "/population",
        "/culture",
      ]),
      "https://www.vd.ch/population": html("Population", "Thèmes", [
        "/population/etat-civil",
      ]),
      "https://www.vd.ch/culture": html("Culture", "Musées"),
      "https://www.vd.ch/population/etat-civil": html(
        "Etat civil",
        "Choisissez",
        ["/population/etat-civil/naissance"],
      ),
      [leaf]: html("Naissance", words(80, "naissance")),
    });
    const search = createOfficialSearch({
      fetchPage: web.fetchPage,
      now: () => new Date(),
    });
    const pages = await search.search(["etat civil naissance"]);
    expect(pages.map((p) => p.url)).toContain(leaf);
  });

  it("never reads a PDF or a page that is not HTML", async () => {
    const pdf = "https://www.ch.ch/fr/naissance-formulaire.pdf";
    const json = "https://www.ch.ch/fr/naissance-donnees/";
    const web = fakeWeb({
      ...base,
      "https://www.ch.ch/sitemap.xml": sitemap([pdf, json, birth]),
      [pdf]: words(80, "naissance"),
      [json]: words(80, "naissance"),
    });
    const fetchPage: typeof web.fetchPage = async (url, allow) => {
      const page = await web.fetchPage(url, allow);
      return url.href === json
        ? { ...page, contentType: "application/json" }
        : page;
    };
    const search = createOfficialSearch({ fetchPage, now: () => new Date() });
    const pages = await search.search(["naissance"]);
    expect(pages.map((p) => p.url)).toEqual([birth]);
    expect(web.fetched).not.toContain(pdf);
  });

  it("returns at most MAX_WEB_PAGES pages and nothing when every site fails", async () => {
    const many = Array.from(
      { length: 10 },
      (_, i) => `https://www.ch.ch/fr/naissance-${i}/`,
    );
    const web = fakeWeb({
      "https://www.ch.ch/robots.txt": "",
      "https://www.ch.ch/sitemap.xml": sitemap(many),
      ...Object.fromEntries(
        many.map((u, i) => [u, html(`N${i}`, words(80, `naissance x${i}`))]),
      ),
    });
    const search = createOfficialSearch({
      fetchPage: web.fetchPage,
      now: () => new Date(),
    });
    const pages = await search.search(["naissance"]);
    // Two per site at most, and only ch.ch answers here.
    expect(pages.length).toBeLessThanOrEqual(MAX_WEB_PAGES);
    expect(pages.length).toBe(2);

    const down = createOfficialSearch({
      fetchPage: fakeWeb({}).fetchPage,
      now: () => new Date(),
    });
    expect(await down.search(["naissance"])).toEqual([]);
  });
});
