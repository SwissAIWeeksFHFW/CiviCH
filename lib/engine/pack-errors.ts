// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { ErrorCode } from "@/lib/schemas";

/** Why a pack could not be loaded. Route handlers map these to an ApiError code. */
export type PackLoadReason =
  | "pack_not_found"
  | "pack_unreadable"
  | "invalid_pack_id"
  | "invalid_yaml"
  /** A source set's sources.json is not valid JSON. */
  | "invalid_json"
  | "schema_invalid"
  | "references_invalid"
  | "snapshot_missing"
  | "snapshot_hash_mismatch";

/**
 * One problem with a pack, located as precisely as we can: a path inside
 * `pack.yaml` (`steps[1].office`), a file path relative to the pack directory
 * (`sources/vd-arrivee.txt`), or `(root)`.
 */
export type PackProblem = {
  path: string;
  message: string;
};

/**
 * A pack failed to load. Carries every problem found, not just the first, so a
 * pack author sees the whole list in one run.
 *
 * Pack content is public official material, so paths and values are safe to
 * put in messages (non-negotiable 2 is about personal data).
 */
export class PackLoadError extends Error {
  readonly packId: string;
  readonly reason: PackLoadReason;
  readonly problems: readonly PackProblem[];

  constructor(
    packId: string,
    reason: PackLoadReason,
    problems: readonly PackProblem[],
  ) {
    super(formatMessage(packId, reason, problems));
    this.name = "PackLoadError";
    this.packId = packId;
    this.reason = reason;
    this.problems = problems;
  }

  /** The `ApiError` code a route handler should answer with. */
  get errorCode(): ErrorCode {
    return this.reason === "pack_not_found" || this.reason === "invalid_pack_id"
      ? "unknown_pack"
      : "invalid_request";
  }
}

const REASON_SUMMARY: Record<PackLoadReason, string> = {
  // A source set has no pack.yaml, so this message covers both kinds of load.
  pack_not_found: "the pack or source set was not found",
  pack_unreadable: "pack directory could not be read",
  invalid_pack_id: "invalid pack id",
  invalid_yaml: "pack.yaml is not valid YAML",
  invalid_json: "sources.json is not valid JSON",
  schema_invalid: "pack.yaml does not match the Pack schema",
  references_invalid: "pack.yaml has broken references",
  snapshot_missing: "a source snapshot is missing",
  snapshot_hash_mismatch: "a source snapshot does not match its sha256",
};

function formatMessage(
  packId: string,
  reason: PackLoadReason,
  problems: readonly PackProblem[],
): string {
  const header = `pack "${packId}": ${REASON_SUMMARY[reason]}`;
  if (problems.length === 0) return header;
  const lines = problems.map((p) => `  - ${p.path}: ${p.message}`);
  return [header, ...lines].join("\n");
}
