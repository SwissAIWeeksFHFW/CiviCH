// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";

import { normalizeCommune, resolveCommune } from "./communes";

describe("resolveCommune", () => {
  it.each([
    ["montreux", "Montreux", "VD"],
    ["MONTREUX", "Montreux", "VD"],
    ["Versoix", "Versoix", "GE"],
    ["gland", "Gland", "VD"],
    ["lausanne", "Lausanne", "VD"],
    ["Lausane", "Lausanne", "VD"],
    ["  Morges. ", "Morges", "VD"],
    ["neuchatel", "Neuchâtel", "NE"],
    ["Yverdon les Bains", "Yverdon-les-Bains", "VD"],
    ["Zell (LU)", "Zell (LU)", "LU"],
    ["Zell LU", "Zell (LU)", "LU"],
  ])("resolves %j to %s %s", (text, name, canton) => {
    expect(resolveCommune(text)).toEqual({ kind: "found", name, canton });
  });

  it("lists every commune sharing a name", () => {
    const zell = resolveCommune("Zell");
    expect(zell.kind).toBe("ambiguous");
    if (zell.kind !== "ambiguous") return;
    expect(zell.candidates).toEqual(
      expect.arrayContaining([
        { name: "Zell (ZH)", canton: "ZH" },
        { name: "Zell (LU)", canton: "LU" },
      ]),
    );
  });

  it("finds nothing for a place that is not a commune", () => {
    expect(resolveCommune("Atlantis")).toEqual({ kind: "none" });
    expect(resolveCommune("")).toEqual({ kind: "none" });
  });

  it("does not guess short names from a typo", () => {
    expect(resolveCommune("Glan").kind).toBe("none");
  });
});

describe("normalizeCommune", () => {
  it("drops case, accents and punctuation", () => {
    expect(normalizeCommune("Château-d'Œx")).toBe(
      normalizeCommune("chateau d oex"),
    );
  });
});
