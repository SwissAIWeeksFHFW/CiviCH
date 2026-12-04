// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { loadPack } from "@/lib/engine";
import { sha256 } from "@/lib/run-record/canonical";
import { PlanResultSchema } from "@/lib/schemas";
import {
  normaliseQuoteText,
  verifyCardQuotes,
  verifyQuotes,
  type SnapshotMap,
  type UnsignedCard,
} from "./verify-quotes";

const SNAPSHOT =
  "Annonce d'arrivée\n\nVous devez vous annoncer dans les 8 jours\n" +
  "après votre arrivée. Émolument : CHF 30.–";
const snapshots: SnapshotMap = { arrivee: SNAPSHOT };
const REAL = "Vous devez vous annoncer dans les 8 jours après votre arrivée.";
const FABRICATED = "Vous devez vous annoncer dans les 30 jours.";

function card(overrides: Partial<UnsignedCard> = {}): UnsignedCard {
  return {
    stepId: "register_lausanne",
    cacheKey: "k",
    summary: "Register in Lausanne.",
    why: {
      step_id: "register_lausanne",
      facts_used: [],
      rule: null,
      evidence: [
        {
          source_id: "arrivee",
          quote: REAL,
          fetched: "2026-12-04",
          sha256: sha256(SNAPSHOT),
        },
      ],
      conclusion: "You must register.",
      conclusion_by: "apertus",
      quotes_verified: true,
    },
    tips: [{ text: "Bring ID.", source_id: "arrivee", quote: "CHF 30.–" }],
    flags: { droppedClaims: 0 },
    ...overrides,
  };
}

describe("normaliseQuoteText", () => {
  it("applies NFC and collapses whitespace only", () => {
    expect(normaliseQuoteText("  Émolument :\n\tCHF  30 ")).toBe(
      "Émolument : CHF 30",
    );
    expect(normaliseQuoteText("Lausanne")).not.toBe("lausanne");
  });
});

describe("verifyQuotes", () => {
  it("keeps a quote that appears in the snapshot", () => {
    const result = verifyQuotes(
      [{ source_id: "arrivee", quote: REAL }],
      snapshots,
    );
    expect(result.verified).toBe(true);
    expect(result.kept).toHaveLength(1);
    expect(result.dropped).toEqual([]);
  });

  it("drops a fabricated quote", () => {
    const fabricated = { source_id: "arrivee", quote: FABRICATED };
    const result = verifyQuotes(
      [{ source_id: "arrivee", quote: REAL }, fabricated],
      snapshots,
    );
    expect(result.verified).toBe(false);
    expect(result.kept).toEqual([{ source_id: "arrivee", quote: REAL }]);
    expect(result.dropped).toEqual([
      { claim: fabricated, index: 1, reason: "quote_not_found" },
    ]);
  });

  it("tolerates whitespace, no-break space and line-break differences", () => {
    const quote = "Vous devez\tvous annoncer dans les 8 jours\r\naprès";
    expect(
      verifyQuotes([{ source_id: "arrivee", quote }], snapshots).verified,
    ).toBe(true);
  });

  it("tolerates NFD vs NFC", () => {
    const quote = "Émolument : CHF 30.–";
    expect(
      verifyQuotes([{ source_id: "arrivee", quote }], snapshots).verified,
    ).toBe(true);
  });

  it("does not fold case or apostrophes", () => {
    const result = verifyQuotes(
      [
        { source_id: "arrivee", quote: "vous devez vous annoncer" },
        { source_id: "arrivee", quote: "Annonce d’arrivée" },
      ],
      snapshots,
    );
    expect(result.dropped.map((d) => d.reason)).toEqual([
      "quote_not_found",
      "quote_not_found",
    ]);
  });

  it("drops quotes citing an unknown source", () => {
    const result = verifyQuotes(
      [
        { source_id: "elsewhere", quote: REAL },
        { source_id: "toString", quote: "function" },
      ],
      snapshots,
    );
    expect(result.dropped.map((d) => d.reason)).toEqual([
      "unknown_source",
      "unknown_source",
    ]);
  });

  it("drops empty and whitespace-only quotes", () => {
    const result = verifyQuotes(
      [
        { source_id: "arrivee", quote: "" },
        { source_id: "arrivee", quote: " \n " },
      ],
      snapshots,
    );
    expect(result.dropped.map((d) => d.reason)).toEqual([
      "empty_quote",
      "empty_quote",
    ]);
  });

  it("drops evidence pinned to a different snapshot", () => {
    const result = verifyQuotes(
      [{ source_id: "arrivee", quote: REAL, sha256: "0".repeat(64) }],
      snapshots,
    );
    expect(result.dropped.map((d) => d.reason)).toEqual(["snapshot_mismatch"]);
  });
});

describe("verifyCardQuotes", () => {
  it("leaves a card with only real quotes unflagged", () => {
    const input = card();
    const { card: out, flag } = verifyCardQuotes(input, snapshots);
    expect(flag).toBeNull();
    expect(out).toEqual(input);
  });

  it("drops fabricated claims, flags the card and gives a reason", () => {
    const base = card();
    const input = card({
      why: {
        ...base.why,
        evidence: [
          ...base.why.evidence,
          { ...base.why.evidence[0]!, quote: FABRICATED },
        ],
      },
      tips: [
        ...base.tips,
        { text: "Invented.", source_id: "nowhere", quote: "CHF 30.–" },
      ],
    });

    const { card: out, flag } = verifyCardQuotes(input, snapshots);

    expect(out.why.evidence).toEqual(base.why.evidence);
    expect(out.tips).toEqual(base.tips);
    expect(out.why.quotes_verified).toBe(false);
    expect(out.flags.droppedClaims).toBe(2);
    expect(out.stepId).toBe(input.stepId);
    expect(flag).toEqual({
      reason: "quotes_dropped",
      dropped: [
        {
          kind: "evidence",
          index: 1,
          source_id: "arrivee",
          reason: "quote_not_found",
        },
        {
          kind: "tip",
          index: 1,
          source_id: "nowhere",
          reason: "unknown_source",
        },
      ],
    });
    expect(JSON.stringify(flag)).not.toContain(FABRICATED);
  });

  it("keeps a re-verified cached card flagged", () => {
    const base = card();
    const first = verifyCardQuotes(
      card({
        why: {
          ...base.why,
          evidence: [{ ...base.why.evidence[0]!, quote: FABRICATED }],
        },
      }),
      snapshots,
    );
    const again = verifyCardQuotes(first.card, snapshots);
    expect(again.flag).toBeNull();
    expect(again.card.flags.droppedClaims).toBe(1);
    expect(again.card.why.quotes_verified).toBe(false);
  });

  it("passes every Giulia card against the vd-moving snapshots", async () => {
    const plan = PlanResultSchema.parse(giuliaPlanJson);
    const { snapshots: packSnapshots } = await loadPack("vd-moving");
    const cards = Object.values(plan.cards);
    expect(cards.length).toBeGreaterThan(0);

    for (const c of cards) {
      const { card: out, flag } = verifyCardQuotes(c, packSnapshots);
      expect(flag, c.stepId).toBeNull();
      expect(out.why.quotes_verified, c.stepId).toBe(true);
      expect(out.why.evidence.length, c.stepId).toBeGreaterThan(0);
    }
  });
});
