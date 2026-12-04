// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";
import {
  IdSchema,
  IsoDateSchema,
  IsoDateTimeSchema,
  Sha256Schema,
  TierSchema,
} from "./common";
import { ConfirmedFactSchema } from "./fact";
import { PackRefSchema } from "./pack";

/** The run record shipped with every plan (ARCHITECTURE.md section 9). */
export const RunManifestSchema = z.object({
  runId: z.string().min(1),
  createdAt: IsoDateTimeSchema,
  app: z.object({ version: z.string().min(1), commit: z.string().min(1) }),
  tier: TierSchema,
  model: z.object({
    /** Requested model id, from APERTUS_MODEL. */
    id: z.string().min(1),
    provider: z.string().min(1),
    weights: z.object({
      repo: z.string().min(1),
      revision: z.string().min(1).optional(),
    }),
    settings: z.object({
      temperature: z.literal(0),
      seed: z.number().int().optional(),
      maxTokens: z.number().int().positive(),
    }),
  }),
  prompts: z.array(
    z.object({
      id: IdSchema,
      version: z.string().min(1),
      sha256: Sha256Schema,
    }),
  ),
  /** null in the AI-drafted tier. */
  pack: PackRefSchema.nullable(),
  sources: z.array(
    z.object({ id: IdSchema, fetched: IsoDateSchema, sha256: Sha256Schema }),
  ),
  /** Confirmed facts only; documents and images are never included. */
  facts: z.array(ConfirmedFactSchema),
  factsHash: Sha256Schema,
  outputs: z.object({
    /** Covers evaluation + layout. */
    structureHash: Sha256Schema,
    /** AI-drafted tier only. */
    draftHash: Sha256Schema.optional(),
    /** Step id → sha256 of its CardText. */
    cardHashes: z.record(IdSchema, Sha256Schema),
    /** Step ids whose cards were reused from the client cache. */
    cachedCards: z.array(IdSchema),
  }),
});
export type RunManifest = z.infer<typeof RunManifestSchema>;
