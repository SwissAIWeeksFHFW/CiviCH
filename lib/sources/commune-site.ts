// Co-authored-by: Claude Code <noreply@anthropic.com>
// From a commune's official name to its website, and which hosts belong to
// that site. Vaud communes publish at www.<name>.ch ("Yverdon-les-Bains" →
// www.yverdon-les-bains.ch); some drop the hyphens, so that is tried too.

/** "Yverdon-les-Bains" → "yverdon-les-bains"; "" when nothing usable is left. */
export function communeSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[\s_./]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  // A DNS label is at most 63 characters.
  return slug.length <= 63 ? slug : "";
}

/** Home pages to try, most likely first. Empty for an unusable name. */
export function siteCandidates(name: string): URL[] {
  const slug = communeSlug(name);
  if (!slug) return [];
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
