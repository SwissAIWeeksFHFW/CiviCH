// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { loadPack } from "@/lib/engine";
import { localizeQuestion } from "./localize-question";

describe("localizeQuestion", () => {
  it("has English wording for every vd-moving question", async () => {
    const { pack } = await loadPack("vd-moving");
    for (const fact of pack.facts) {
      const q = localizeQuestion({
        factId: fact.id,
        type: fact.type,
        text: fact.question,
        why: fact.why,
      });
      expect(q.text, fact.id).not.toBe(fact.question);
      expect(q.why, fact.id).not.toBe(fact.why);
    }
  });

  it("labels options but keeps the pack's values", () => {
    const q = localizeQuestion({
      factId: "permit",
      type: "choice",
      text: "Quel permis de séjour avez-vous ?",
      why: "…",
      options: [
        { value: "B", label: "B" },
        { value: "X", label: "X" },
      ],
    });
    expect(q.text).toBe("Which residence permit do you have?");
    expect(q.options).toEqual([
      { value: "B", label: "B permit" },
      { value: "X", label: "X" },
    ]);
  });

  it("leaves unknown facts in the pack's wording", () => {
    const q = { factId: "other", type: "text", text: "Q ?", why: "W" } as const;
    expect(localizeQuestion(q)).toEqual(q);
  });
});
