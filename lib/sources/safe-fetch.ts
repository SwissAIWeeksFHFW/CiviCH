// Co-authored-by: Claude Code <noreply@anthropic.com>
// Guarded HTTP GET for commune pages (ARCHITECTURE.md section 10): https on
// .ch hosts only, every resolved IP checked when connecting, redirects only
// to hosts the caller allows, size and time limits. Errors are typed and
// never carry the URL (it reveals where someone moves).
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isPublicAddress } from "./address";

export const USER_AGENT =
  "CiviCH/0.1 (public-interest civic assistant; reads official commune pages)";
export const PAGE_TIMEOUT_MS = 10_000;
export const PAGE_MAX_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 3;

export type SourceFetchErrorCode =
  | "blocked_url"
  | "blocked_address"
  | "too_large"
  | "timeout"
  | "http_error"
  | "not_html"
  | "network";

export class SourceFetchError extends Error {
  readonly code: SourceFetchErrorCode;
  constructor(code: SourceFetchErrorCode) {
    super(`commune page fetch failed: ${code}`);
    this.name = "SourceFetchError";
    this.code = code;
  }
}

/** One HTTP exchange, no redirects followed. */
export type RawResponse = {
  status: number;
  location?: string;
  contentType: string;
  body: string;
};

export type Transport = (url: URL) => Promise<RawResponse>;

/** A page after redirects. */
export type FetchedPage = {
  /** The URL that was asked for. */
  url: string;
  /** Where the page actually came from, after redirects. */
  finalUrl: string;
  status: number;
  contentType: string;
  body: string;
};

/** Only https URLs on a .ch host name (no IP literals, no ports, no users). */
export function isAllowedUrl(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ch$/i.test(url.hostname)
  );
}

/**
 * dns.lookup that fails unless every address is public, so the socket can
 * only connect to a checked address (no DNS rebinding between check and use).
 */
export function checkedLookup(
  resolve: typeof dnsLookup = dnsLookup,
): LookupFunction {
  return ((hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, "", 4);
      const list = addresses as unknown as LookupAddress[];
      if (list.length === 0 || !list.every((a) => isPublicAddress(a.address))) {
        return callback(new SourceFetchError("blocked_address"), "", 4);
      }
      if (options.all) return callback(null, list as never);
      const first = list[0] as LookupAddress;
      return callback(null, first.address, first.family);
    });
  }) as LookupFunction;
}

function charsetOf(contentType: string): string {
  const m = /charset=([\w-]+)/i.exec(contentType);
  const charset = m?.[1]?.toLowerCase() ?? "utf-8";
  return ["utf-8", "utf8", "iso-8859-1", "latin1", "windows-1252"].includes(
    charset,
  )
    ? charset
    : "utf-8";
}

/** The real network transport: node:https with the checked lookup. */
export function httpsTransport(
  options: {
    timeoutMs?: number;
    maxBytes?: number;
    lookup?: LookupFunction;
  } = {},
): Transport {
  const timeoutMs = options.timeoutMs ?? PAGE_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? PAGE_MAX_BYTES;
  const lookup = options.lookup ?? checkedLookup();
  return (url) =>
    new Promise<RawResponse>((resolve, reject) => {
      const req = https.get(
        url,
        {
          lookup,
          headers: {
            "user-agent": USER_AGENT,
            accept: "text/html,application/xhtml+xml,text/plain;q=0.8",
            "accept-language": "fr-CH,fr;q=0.9",
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const contentType = String(res.headers["content-type"] ?? "");
          const location = res.headers.location;
          if (status >= 300 && status < 400) {
            res.resume();
            resolve({ status, location, contentType, body: "" });
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              req.destroy(new SourceFetchError("too_large"));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => {
            const body = new TextDecoder(charsetOf(contentType)).decode(
              Buffer.concat(chunks),
            );
            resolve({ status, contentType, body });
          });
          res.on("error", reject);
        },
      );
      const timer = setTimeout(
        () => req.destroy(new SourceFetchError("timeout")),
        timeoutMs,
      );
      req.on("close", () => clearTimeout(timer));
      req.on("error", (err) =>
        reject(
          err instanceof SourceFetchError
            ? err
            : new SourceFetchError("network"),
        ),
      );
    });
}

/**
 * GET `url`, following at most MAX_REDIRECTS redirects, each of which must
 * stay on an allowed URL whose host passes `allowHost`.
 */
export async function safeFetch(
  url: URL,
  deps: { transport: Transport; allowHost: (host: string) => boolean },
): Promise<FetchedPage> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUrl(current) || !deps.allowHost(current.hostname)) {
      throw new SourceFetchError("blocked_url");
    }
    const res = await deps.transport(current);
    if (res.status >= 300 && res.status < 400) {
      if (!res.location) throw new SourceFetchError("http_error");
      current = new URL(res.location, current);
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new SourceFetchError("http_error");
    }
    return {
      url: url.href,
      finalUrl: current.href,
      status: res.status,
      contentType: res.contentType,
      body: res.body,
    };
  }
  throw new SourceFetchError("http_error");
}
