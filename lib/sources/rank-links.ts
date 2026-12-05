// Co-authored-by: Claude Code <noreply@anthropic.com>
// Which links of a commune site are worth reading for a move: arrival,
// departure, the population office, dogs, vehicles. Deterministic keyword
// scores on the link text and path; files and unrelated sections are left
// out. With a focus (#186), pages for the other direction of the move and
// for the other nationality group rank lower, so a commune's few page reads
// go to the pages that concern this user.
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
  "logout",
  "iam-ui",
];

/**
 * Pages for procedures the pack's rules cover, or for other groups of
 * people: never worth one of a commune's few page reads.
 */
const OTHER = ["renouvellement", "etudiant", "asile", "petite-enfance"];

/** What the pages are read for: the commune's role in the move, and the user. */
export type RankFocus = {
  role?: "from" | "to";
  /** The user has a residence permit (is a foreign national). */
  foreign?: boolean;
};

const ARRIVAL = [
  "arrivee",
  "arrival",
  "arrivant",
  "nouvel habitant",
  "nouvel-le-habitant",
  "nouveaux habitants",
  "nouveaux-habitants",
  "inscription",
  "installer",
];
const DEPARTURE = ["depart"];
/** Moving within one commune: neither leaving nor arriving. */
const WITHIN = ["demenagement dans", "demenagement-dans"];
const FOREIGN = [
  "etranger",
  "etrangere",
  "ue-aele",
  "ue/aele",
  "autre-nationalite",
  "etats tiers",
  "etat tiers",
];
const SWISS = ["suissesse", "nationalite suisse", "inscription-suisse"];
const FILE = /\.(pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|gif|svg|mp4|ics)$/i;

const has = (hay: string, words: readonly string[]) =>
  words.some((k) => hay.includes(k));

export function linkScore(link: PageLink, focus: RankFocus = {}): number {
  if (FILE.test(link.url.pathname)) return -100;
  // Map and GIS subdomains have no procedure text.
  if (/^(map|maps|carto|geo)[.-]/i.test(link.url.hostname)) return -100;
  const hay = `${fold(link.text)} ${fold(decodeURIComponent(link.url.pathname))}`;
  let score = 0;
  for (const k of STRONG) if (hay.includes(k)) score += 6;
  for (const k of MEDIUM) if (hay.includes(k)) score += 3;
  for (const k of NEGATIVE) if (hay.includes(k)) score -= 6;
  if (has(hay, OTHER)) score -= 30;
  if (focus.role) {
    const own = focus.role === "to" ? ARRIVAL : DEPARTURE;
    const other = focus.role === "to" ? DEPARTURE : ARRIVAL;
    if (has(hay, own)) score += 8;
    if (has(hay, other)) score -= 12;
    if (has(hay, WITHIN)) score -= 8;
  }
  if (focus.foreign !== undefined) {
    if (has(hay, focus.foreign ? FOREIGN : SWISS)) score += 4;
    if (has(hay, focus.foreign ? SWISS : FOREIGN)) score -= 4;
  }
  return score;
}

/** Links scoring at least 3, best first; shorter paths win ties. */
export function rankLinks(
  links: readonly PageLink[],
  focus: RankFocus = {},
): PageLink[] {
  return links
    .map((link) => ({ link, score: linkScore(link, focus) }))
    .filter((x) => x.score >= 3)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.link.url.pathname.length - b.link.url.pathname.length ||
        a.link.url.href.localeCompare(b.link.url.href),
    )
    .map((x) => x.link);
}
