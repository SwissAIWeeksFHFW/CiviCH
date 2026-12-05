// Co-authored-by: Claude Code <noreply@anthropic.com>
// From a commune's official name to its website, and which hosts belong to
// that site. Vaud communes publish at www.<name>.ch ("Yverdon-les-Bains" →
// www.yverdon-les-bains.ch); some drop the hyphens, so that is tried too.
// Only official Vaud communes get a site: the caller never picks the host.
import { VD_COMMUNES } from "./vd-communes";

/** "Yverdon-les-Bains" → "yverdon-les-bains"; "" when nothing usable is left. */
export function communeSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/['’`]/g, "")
    .replace(/[\s_./]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  // A DNS label is at most 63 characters.
  return slug.length <= 63 ? slug : "";
}

/** The register adds " (VD)" to names other cantons share ("Renens (VD)"). */
const withoutCanton = (name: string) => name.replace(/\s*\(VD\)$/, "");

/** Official names by slug, with and without the " (VD)" suffix. */
const OFFICIAL = new Map<string, string>(
  VD_COMMUNES.flatMap((name) => [
    [communeSlug(withoutCanton(name)), name],
    [communeSlug(name), name],
  ]),
);

/**
 * The official name of the Vaud commune `name` refers to, ignoring case,
 * accents and punctuation ("yverdon les bains" → "Yverdon-les-Bains",
 * "Renens" → "Renens (VD)"); undefined when it is not one.
 */
export function officialCommune(name: string): string | undefined {
  const slug = communeSlug(name);
  return slug ? OFFICIAL.get(slug) : undefined;
}

/**
 * Home pages to try, most likely first. Empty unless `name` is an official
 * Vaud commune, so a user can never choose which host the server fetches.
 */
export function siteCandidates(name: string): URL[] {
  const official = officialCommune(name);
  if (!official) return [];
  const slug = communeSlug(withoutCanton(official));
  const slugs = [slug, slug.replace(/-/g, "")];
  return [...new Set(slugs)].map((s) => new URL(`https://www.${s}.ch/`));
}

/** "www.lausanne.ch" → "lausanne.ch". */
export function siteDomain(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Whether `host` is the commune's site or one of its subdomains. */
export function onSite(host: string, domain: string): boolean {
  const h = host.toLowerCase();
  return h === domain || h.endsWith(`.${domain}`);
}
