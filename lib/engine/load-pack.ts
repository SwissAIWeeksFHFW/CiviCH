// Co-authored-by: Claude Code <noreply@anthropic.com>
import { readFile } from "node:fs/promises";
import path from "node:path";
import { LineCounter, parseDocument, type YAMLError } from "yaml";
import type { z } from "zod";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import {
  type LoadedPack,
  LoadedPackSchema,
  type Pack,
  PackIdSchema,
  PackSchema,
} from "@/lib/schemas";
import { PackLoadError, type PackProblem } from "./pack-errors";
import { checkPackReferences } from "./pack-references";

/** Where packs live, relative to the project root. */
const PACKS_DIR = "packs";
const PACK_FILE = "pack.yaml";

export type LoadPackOptions = {
  /**
   * Directory holding pack directories. Defaults to `<cwd>/packs`; tests and
   * the replay CLI point it elsewhere.
   */
  packsDir?: string;
};

/**
 * Loads `packs/<id>/pack.yaml`: parses the YAML, validates it against
 * `PackSchema`, checks the references the schema cannot express, verifies every
 * source snapshot against its declared sha256, and computes the `packHash` that
 * pins this exact rules + evidence set in a run record.
 *
 * The only file-reading function in `lib/engine`; everything downstream of it is
 * pure. Throws `PackLoadError` listing every problem found.
 */
export async function loadPack(
  id: string,
  options: LoadPackOptions = {},
): Promise<LoadedPack> {
  // Guards the path join below: pack ids are lowercase kebab-case, so they
  // cannot contain a separator or "..".
  const parsedId = PackIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new PackLoadError(id, "invalid_pack_id", [
      { path: "(root)", message: "pack id must be lowercase kebab-case" },
    ]);
  }

  const packsDir = options.packsDir ?? path.join(process.cwd(), PACKS_DIR);
  const packDir = path.join(packsDir, parsedId.data);
  const packFile = path.join(packDir, PACK_FILE);

  const pack = parsePack(id, await readPackFile(id, packFile));

  if (pack.id !== parsedId.data) {
    throw new PackLoadError(id, "references_invalid", [
      {
        path: "id",
        message: `pack id "${pack.id}" does not match its directory "${parsedId.data}"`,
      },
    ]);
  }

  const referenceProblems = checkPackReferences(pack);
  if (referenceProblems.length > 0) {
    throw new PackLoadError(id, "references_invalid", referenceProblems);
  }

  const { snapshots, snapshotHashes } = await readSnapshots(id, pack, packDir);

  // ARCHITECTURE.md section 8: packHash = sha256(canonicalJson({ pack, snapshotHashes })).
  const packHash = sha256(canonicalJson({ pack, snapshotHashes }));

  return LoadedPackSchema.parse({
    pack,
    packHash,
    snapshots,
  } satisfies LoadedPack);
}

async function readPackFile(id: string, packFile: string): Promise<string> {
  try {
    return await readFile(packFile, "utf8");
  } catch (cause) {
    const code = errnoOf(cause);
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new PackLoadError(id, "pack_not_found", [
        { path: PACK_FILE, message: "file does not exist" },
      ]);
    }
    throw new PackLoadError(id, "pack_unreadable", [
      {
        path: PACK_FILE,
        message: `cannot be read (${code ?? "unknown error"})`,
      },
    ]);
  }
}

function parsePack(id: string, text: string): Pack {
  // prettyErrors would fold a source excerpt into each message; we want one
  // line per problem, so the line and column come from the LineCounter.
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter, prettyErrors: false });
  if (document.errors.length > 0) {
    throw new PackLoadError(
      id,
      "invalid_yaml",
      document.errors.map((error) => yamlProblem(error, lineCounter)),
    );
  }

  let raw: unknown;
  try {
    raw = document.toJS();
  } catch (cause) {
    throw new PackLoadError(id, "invalid_yaml", [
      {
        path: PACK_FILE,
        message: cause instanceof Error ? cause.message : "cannot be converted",
      },
    ]);
  }

  const parsed = PackSchema.safeParse(raw);
  if (!parsed.success) {
    throw new PackLoadError(id, "schema_invalid", issueProblems(parsed.error));
  }
  return parsed.data;
}

async function readSnapshots(
  id: string,
  pack: Pack,
  packDir: string,
): Promise<{
  snapshots: Record<string, string>;
  snapshotHashes: Record<string, string>;
}> {
  const snapshots: Record<string, string> = {};
  const snapshotHashes: Record<string, string> = {};
  const missing: PackProblem[] = [];
  const mismatched: PackProblem[] = [];

  for (const [index, source] of pack.sources.entries()) {
    const file = path.join(packDir, source.snapshot);
    // Belt and braces: SnapshotPathSchema already rejects "..", but a snapshot
    // must never be able to read outside its pack directory.
    if (path.relative(packDir, file).startsWith("..")) {
      missing.push({
        path: `sources[${index}].snapshot`,
        message: `"${source.snapshot}" is outside the pack directory`,
      });
      continue;
    }

    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch (cause) {
      const code = errnoOf(cause);
      missing.push({
        path: source.snapshot,
        message:
          code === "ENOENT"
            ? `snapshot for source "${source.id}" does not exist`
            : `snapshot for source "${source.id}" cannot be read (${code ?? "unknown error"})`,
      });
      continue;
    }

    const actual = sha256(bytes);
    if (actual !== source.sha256) {
      // A snapshot that drifted from its hash is no longer evidence: quotes
      // would be checked against text nobody attested to (non-negotiable 4).
      mismatched.push({
        path: source.snapshot,
        message: `sha256 mismatch for source "${source.id}": pack declares ${source.sha256}, file is ${actual}`,
      });
      continue;
    }

    snapshots[source.id] = bytes.toString("utf8");
    snapshotHashes[source.id] = actual;
  }

  if (missing.length > 0) {
    throw new PackLoadError(id, "snapshot_missing", [
      ...missing,
      ...mismatched,
    ]);
  }
  if (mismatched.length > 0) {
    throw new PackLoadError(id, "snapshot_hash_mismatch", mismatched);
  }
  return { snapshots, snapshotHashes };
}

function yamlProblem(error: YAMLError, lineCounter: LineCounter): PackProblem {
  const offset = error.pos[0];
  const at = lineCounter.linePos(offset);
  return {
    path: `${PACK_FILE}:${at.line}:${at.col}`,
    message: `${error.message} (${error.code})`,
  };
}

function issueProblems(error: z.ZodError): PackProblem[] {
  return error.issues.map((issue) => ({
    path: formatPath(issue.path),
    message: issue.message,
  }));
}

/** `["steps", 1, "office"]` → `steps[1].office`. */
function formatPath(segments: readonly PropertyKey[]): string {
  let out = "";
  for (const segment of segments) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
      continue;
    }
    const key = String(segment);
    out += out === "" ? key : `.${key}`;
  }
  return out === "" ? "(root)" : out;
}

function errnoOf(cause: unknown): string | undefined {
  return cause !== null &&
    typeof cause === "object" &&
    "code" in cause &&
    typeof cause.code === "string"
    ? cause.code
    : undefined;
}
