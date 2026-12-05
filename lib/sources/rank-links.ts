// Co-authored-by: Claude Code <noreply@anthropic.com>
// Which links of a commune site are worth reading for a move: arrival,
// departure, the population office, dogs, vehicles. Deterministic keyword
// scores on the link text and path; files and unrelated sections are left
// out. (#185 lets Apertus pick among the top links.)
import type { PageLink } from "./html";

const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const STRONG = [
  "controle des habitants",
  "controle-des-habitants",
  "office de la population",
  "office-de-la-population",
  "service de la population",
  "service-de-la-population",
  "bureau des habitants",
  "service des habitants",
  "service-des-habitants",
  "arrivee",
  "arrival",
  "nouvel habitant",
  "nouvel-le-habitant",
  "nouveaux habitants",
  "nouveaux-habitants",
  "installer",
  "demenag",
  "depart",
  "changement d'adresse",
  "changement-d-adresse",
  "annonce",
];
const MEDIUM = [
  "habitant",
  "population",
  "chien",
  "vehicule",
  "permis",
  "etranger",
  "attestation",
  "domicile",
  "residence",
  "guichet",
];
const NEGATIVE = [
  "archive",
  "subvention",
  "emploi",
  "offre",
  "actualite",
  "news",
  "agenda",
  "evenement",
  "manifestation",
  "piscine",
  "dechet",
  "culture",
  "sport",
  "login",
  "connexion",
  "recherche",
  "search",
  "facebook",
  "instagram",
  "twitter",
  "linkedin",
  "youtube",
  "conseil-communal",
  "seance",
  "proces-verbal",
  "carte-habitante",
  "acces-direct",
  "plan de ville",
  "geoportail",
];
const FILE = /\.(pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|gif|svg|mp4|ics)$/i;

export function linkScore(link: PageLink): number {
  if (FILE.test(link.url.pathname)) return -100;
  // Map and GIS subdomains have no procedure text.
  if (/^(map|maps|carto|geo)[.-]/i.test(link.url.hostname)) return -100;
  const hay = `${fold(link.text)} ${fold(decodeURIComponent(link.url.pathname))}`;
  let score = 0;
  for (const k of STRONG) if (hay.includes(k)) score += 6;
  for (const k of MEDIUM) if (hay.includes(k)) score += 3;
  for (const k of NEGATIVE) if (hay.includes(k)) score -= 6;
  return score;
}

/** Links scoring at least 3, best first; shorter paths win ties. */
export function rankLinks(links: readonly PageLink[]): PageLink[] {
  return links
    .map((link) => ({ link, score: linkScore(link) }))
    .filter((x) => x.score >= 3)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.link.url.pathname.length - b.link.url.pathname.length ||
        a.link.url.href.localeCompare(b.link.url.href),
    )
    .map((x) => x.link);
}
