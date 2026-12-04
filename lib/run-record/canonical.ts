// Co-authored-by: Claude Code <noreply@anthropic.com>
import { createHash } from "node:crypto";

/**
 * Canonical JSON (RFC 8785 style, ARCHITECTURE.md section 9): object keys sorted
 * by UTF-16 code unit, no insignificant whitespace, numbers in shortest
 * round-trip form. Every hash in a run record is the sha256 of this string, so
 * the same input must always produce the same bytes.
 *
 * `undefined` object properties are dropped, like `JSON.stringify`. Anything
 * JSON cannot represent (functions, symbols, BigInt, NaN, Infinity) throws
 * rather than being silently coerced.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value, []);
}

/** sha256 as lowercase hex. Strings are hashed as UTF-8; bytes are hashed as given. */
export function sha256(data: string | Uint8Array): string {
  const hash = createHash("sha256");
  hash.update(typeof data === "string" ? Buffer.from(data, "utf8") : data);
  return hash.digest("hex");
}

function serialize(value: unknown, path: string[]): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) {
        throw new CanonicalJsonError(`${value} is not representable`, path);
      }
      // JSON.stringify already emits the shortest round-tripping form, and -0 as "0".
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new CanonicalJsonError(
        `cannot canonicalise a ${typeof value}`,
        path,
      );
  }

  if (Array.isArray(value)) {
    const items = value.map((item, index) =>
      // Array holes and undefined members become null, like JSON.stringify.
      item === undefined ? "null" : serialize(item, [...path, String(index)]),
    );
    return `[${items.join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, member]) => member !== undefined)
    // Code-unit order: plain `<` on JS strings compares UTF-16 code units.
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const members = entries.map(
    ([key, member]) =>
      `${JSON.stringify(key)}:${serialize(member, [...path, key])}`,
  );
  return `{${members.join(",")}}`;
}

/** Thrown when a value cannot be represented as canonical JSON. */
export class CanonicalJsonError extends Error {
  constructor(reason: string, path: string[]) {
    const where = path.length > 0 ? path.join(".") : "(root)";
    super(`canonicalJson: ${where}: ${reason}`);
    this.name = "CanonicalJsonError";
  }
}
