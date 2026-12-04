import { readFile } from "node:fs/promises";
import path from "node:path";
import { canonicalJson, sha256 } from "@/lib/run-record/canonical";
import { PackIdSchema, type Source, SourceSchema } from "@/lib/schemas";
import { z } from "zod";
import { PackLoadError } from "./pack-errors";
import { errnoOf, readSnapshots } from "./snapshots";

const PACKS_DIR = "packs";
const SOURCES_FILE = "sources.json";

/**
 * A procedure we have official sources for but no rules: the AI-drafted tier
 * (ARCHITECTURE.md section 8). `draft_plan` gets these snapshots as grounding
 * and every card it writes says "Confirm with: {office}", because nothing here
 * has been rule-checked.
 *
 * `setHash` is built the same way as a pack's `packHash`, so a run record can
 * pin which evidence an AI-drafted plan was written from.
 */
export type LoadedSourceSet = {
  id: string;
  sources: Source[];
  /** Source id → snapshot text. */
  snapshots: Record<string, string>;
  setHash: string;
};

export type LoadSourceSetOptions = {
  /** Defaults to `<cwd>/packs`; tests point it elsewhere. */
  packsDir?: string;
};

/**
 * Loads `packs/<id>/sources.json` and its snapshots, without a `pack.yaml`.
 *
 * Reuses the pack loader's snapshot check, so a set whose snapshot no longer
 * matches its sha256 fails to load here too: the AI-drafted tier is labelled
 * "not rule-checked", never "not checked at all".
 */
export async function loadSourceSet(
  id: string,
  options: LoadSourceSetOptions = {},
): Promise<LoadedSourceSet> {
  const parsedId = PackIdSchema.safeParse(id);
  if (!parsedId.success) {
    throw new PackLoadError(id, "invalid_pack_id", [
      { path: "(root)", message: "pack id must be lowercase kebab-case" },
    ]);
  }

  const packsDir = options.packsDir ?? path.join(process.cwd(), PACKS_DIR);
  const dir = path.join(packsDir, parsedId.data);
  const sources = parseSources(id, await readSourcesFile(id, dir));

  const { snapshots, snapshotHashes } = await readSnapshots(id, sources, dir);
  const setHash = sha256(canonicalJson({ sources, snapshotHashes }));

  return { id: parsedId.data, sources, snapshots, setHash };
}

async function readSourcesFile(id: string, dir: string): Promise<string> {
  try {
    return await readFile(path.join(dir, SOURCES_FILE), "utf8");
  } catch (cause) {
    const code = errnoOf(cause);
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new PackLoadError(id, "pack_not_found", [
        { path: SOURCES_FILE, message: "file does not exist" },
      ]);
    }
    throw new PackLoadError(id, "pack_unreadable", [
      {
        path: SOURCES_FILE,
        message: `cannot be read (${code ?? "unknown error"})`,
      },
    ]);
  }
}

function parseSources(id: string, text: string): Source[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (cause) {
    throw new PackLoadError(id, "invalid_json", [
      {
        path: SOURCES_FILE,
        message: cause instanceof Error ? cause.message : "is not valid JSON",
      },
    ]);
  }

  const parsed = z.array(SourceSchema).min(1).safeParse(raw);
  if (!parsed.success) {
    throw new PackLoadError(
      id,
      "schema_invalid",
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  // A duplicate id would silently overwrite a snapshot in the map below.
  const seen = new Set<string>();
  for (const [index, source] of parsed.data.entries()) {
    if (seen.has(source.id)) {
      throw new PackLoadError(id, "references_invalid", [
        { path: `[${index}].id`, message: `duplicate id "${source.id}"` },
      ]);
    }
    seen.add(source.id);
  }
  return parsed.data;
}
