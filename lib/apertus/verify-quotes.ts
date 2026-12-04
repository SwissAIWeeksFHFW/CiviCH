// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { CardText } from "@/lib/schemas";
import { sha256 } from "@/lib/run-record/canonical";

/**
 * The quote check (ARCHITECTURE.md section 6, stage 7b; non-negotiable 4).
 *
 * Every quote Apertus writes must appear verbatim in the snapshot of the source
 * it cites. Failing claims are dropped, never "fixed up"; the card keeps its
 * step (structure comes from the rules) but is flagged.
 *
 * Pure: no I/O, no model client. The caller passes the snapshots it already has
 * (`LoadedPack.snapshots`, or the pack embedded in a replay bundle).
 */

/** Source id → snapshot text, as in `LoadedPack.snapshots`. */
export type SnapshotMap = Readonly<Record<string, string>>;

/** Anything that quotes a source: evidence, a tip, an `/api/ask` citation. */
export type Claim = { source_id: string; quote: string };

export type ClaimDropReason =
  /** The quote is empty once normalised. */
  | "empty_quote"
  /** The cited source is not in the snapshot map. */
  | "unknown_source"
  /** The evidence pins a snapshot hash that differs from the snapshot given. */
  | "snapshot_mismatch"
  /** The quote does not appear in the snapshot. */
  | "quote_not_found";

export type DroppedClaim<C extends Claim> = {
  claim: C;
  /** Position of the claim in the input list. */
  index: number;
  reason: ClaimDropReason;
};

export type VerifiedClaims<C extends Claim> = {
  /** Claims that passed, unchanged and in input order. */
  kept: C[];
  dropped: DroppedClaim<C>[];
  /** True when nothing was dropped. */
  verified: boolean;
};

/**
 * The agreed normalisation and nothing more: Unicode NFC, every whitespace run
 * (including no-break spaces) collapsed to one space, ends trimmed. No case
 * folding, no quote or apostrophe folding.
 */
export function normaliseQuoteText(text: string): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim();
}

/**
 * Checks each claim against the snapshot of the source it cites. A claim that
 * carries a `sha256` (evidence) must also cite the exact snapshot given.
 */
export function verifyQuotes<C extends Claim & { sha256?: string }>(
  claims: readonly C[],
  snapshots: SnapshotMap,
): VerifiedClaims<C> {
  const normalised = new Map<string, string>();
  const hashes = new Map<string, string>();
  const kept: C[] = [];
  const dropped: DroppedClaim<C>[] = [];

  claims.forEach((claim, index) => {
    const reason = checkClaim(claim, snapshots, normalised, hashes);
    if (reason === null) kept.push(claim);
    else dropped.push({ claim, index, reason });
  });

  return { kept, dropped, verified: dropped.length === 0 };
}

function checkClaim(
  claim: Claim & { sha256?: string },
  snapshots: SnapshotMap,
  normalised: Map<string, string>,
  hashes: Map<string, string>,
): ClaimDropReason | null {
  const quote = normaliseQuoteText(claim.quote);
  if (quote === "") return "empty_quote";

  if (!Object.hasOwn(snapshots, claim.source_id)) return "unknown_source";
  const raw = snapshots[claim.source_id];
  if (raw === undefined) return "unknown_source";

  if (claim.sha256 !== undefined) {
    let hash = hashes.get(claim.source_id);
    if (hash === undefined) {
      hash = sha256(raw);
      hashes.set(claim.source_id, hash);
    }
    if (hash !== claim.sha256) return "snapshot_mismatch";
  }

  let text = normalised.get(claim.source_id);
  if (text === undefined) {
    text = normaliseQuoteText(raw);
    normalised.set(claim.source_id, text);
  }
  return text.includes(quote) ? null : "quote_not_found";
}

/** A card before the server signs it. */
export type UnsignedCard = Omit<CardText, "mac">;

export type CardFlag = {
  reason: "quotes_dropped";
  /** Which claims were dropped and why. Ids only, no quote text. */
  dropped: {
    kind: "evidence" | "tip";
    index: number;
    source_id: string;
    reason: ClaimDropReason;
  }[];
};

export type VerifiedCard = {
  card: UnsignedCard;
  /** null when every quote passed. */
  flag: CardFlag | null;
};

/**
 * Runs the quote check over a card's evidence and tips: failing claims are
 * removed, `why.quotes_verified` and `flags.droppedClaims` are set from the
 * result, and the reasons come back in `flag`. Re-running it on its own output
 * keeps `droppedClaims` (a cached card stays flagged).
 */
export function verifyCardQuotes(
  card: UnsignedCard,
  snapshots: SnapshotMap,
): VerifiedCard {
  const evidence = verifyQuotes(card.why.evidence, snapshots);
  const tips = verifyQuotes(card.tips, snapshots);

  const dropped: CardFlag["dropped"] = [
    ...evidence.dropped.map((d) => toFlagEntry("evidence", d)),
    ...tips.dropped.map((d) => toFlagEntry("tip", d)),
  ];
  const droppedClaims = card.flags.droppedClaims + dropped.length;

  return {
    card: {
      ...card,
      why: {
        ...card.why,
        evidence: evidence.kept,
        quotes_verified: droppedClaims === 0,
      },
      tips: tips.kept,
      flags: { ...card.flags, droppedClaims },
    },
    flag: dropped.length === 0 ? null : { reason: "quotes_dropped", dropped },
  };
}

function toFlagEntry(
  kind: "evidence" | "tip",
  { claim, index, reason }: DroppedClaim<Claim>,
): CardFlag["dropped"][number] {
  return { kind, index, source_id: claim.source_id, reason };
}
