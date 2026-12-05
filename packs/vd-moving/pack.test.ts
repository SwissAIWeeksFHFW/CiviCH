// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { evaluate as evaluatePack, loadPack } from "@/lib/engine";
import { PlanResultSchema, type JsonLogic } from "@/lib/schemas";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import versions from "./versions.json";

const loaded = await loadPack("vd-moving");
const { pack } = loaded;
const giulia = PlanResultSchema.parse(giuliaPlanJson);

type Value = string | number | boolean | null;
type Facts = Record<string, Value>;

/**
 * Three-valued JSONLogic for the operators this pack uses (var, ==, !=, in,
 * and). A missing fact gives null; `and` is false as soon as one branch is
 * false, otherwise null if any branch is unknown. Stand-in until the engine's
 * `evaluate` lands; it only checks that the rules say what the fixture shows.
 */
function evaluate(expr: JsonLogic, facts: Facts): Value | Value[] {
  if (expr === null || typeof expr !== "object") return expr;
  if (Array.isArray(expr)) return expr.map((e) => evaluate(e, facts) as Value);
  const [op, raw] = Object.entries(expr)[0] ?? [];
  const args = Array.isArray(raw) ? raw : [raw];
  if (op === "var") {
    const name = String(args[0]);
    return name in facts ? (facts[name] ?? null) : null;
  }
  const values = args.map((a) => evaluate(a as JsonLogic, facts));
  if (values.some((v) => v === null)) {
    if (op === "and" && values.includes(false)) return false;
    return null;
  }
  switch (op) {
    case "==":
      return values[0] === values[1];
    case "!=":
      return values[0] !== values[1];
    case "in":
      return (values[1] as Value[]).includes(values[0] as Value);
    case "and":
      return values.every(Boolean);
    default:
      throw new Error(`operator "${op}" not supported by this test`);
  }
}

const statusOf = (result: unknown) =>
  result === null ? "undecidable" : result ? "included" : "excluded";

describe("packs/vd-moving/pack.yaml", () => {
  it("loads and validates (schema, references, snapshot hashes)", () => {
    expect(pack.id).toBe("vd-moving");
    expect(pack.sources).toHaveLength(Object.keys(loaded.snapshots).length);
  });

  it("records its packHash for the current version in versions.json", () => {
    expect((versions as Record<string, string>)[pack.version]).toBe(
      loaded.packHash,
    );
  });

  it("has 10 to 14 steps, each backed by at least one source", () => {
    expect(pack.steps.length).toBeGreaterThanOrEqual(10);
    expect(pack.steps.length).toBeLessThanOrEqual(14);
    for (const step of pack.steps) {
      expect(step.sources.length, step.id).toBeGreaterThan(0);
    }
  });

  it("only uses sources listed in sources.json, unchanged", async () => {
    const { default: list } = await import("./sources.json");
    expect(pack.sources).toEqual(list);
  });
});

describe("packs/vd-moving for Giulia (fixtures/giulia-plan.json)", () => {
  const facts: Facts = Object.fromEntries(
    giulia.manifest.facts.map((f) => [f.id, f.value as Value]),
  );
  const decisions = giulia.evaluation?.decisions ?? [];
  const steps = new Map(pack.steps.map((s) => [s.id, s]));

  it("pins this pack's id, version and hash", () => {
    expect(giulia.manifest.pack).toEqual({
      id: pack.id,
      version: pack.version,
      sha256: loaded.packHash,
    });
  });

  it("uses the pack's rules and gets the fixture's status for each step", () => {
    for (const d of decisions) {
      const step = steps.get(d.stepId);
      expect(step, d.stepId).toBeDefined();
      expect(d.trace.rule?.expr, d.stepId).toEqual(step?.applies_if);
      expect(statusOf(evaluate(step!.applies_if, facts)), d.stepId).toBe(
        d.status,
      );
    }
  });

  it("decides every step of the pack for Giulia as reviewed", () => {
    const result = Object.fromEntries(
      pack.steps.map((s) => [s.id, statusOf(evaluate(s.applies_if, facts))]),
    );
    expect(result).toEqual({
      forward_mail: "included",
      notify_utilities: "included",
      deregister_morges: "included",
      deregister_other_commune: "excluded",
      deregister_dog: "included",
      register_lausanne: "included",
      register_other_commune: "excluded",
      change_address_same_commune: "excluded",
      renew_permit: "undecidable", // permit_expires_soon not answered
      update_vehicle: "included",
      register_dog: "included",
      health_insurer: "included",
      enrol_school: "excluded",
    });
  });

  it("moves within one commune: only the address change, no departure or arrival (#194)", () => {
    // Giulia's facts, but she moves to another flat in Lausanne.
    const facts = giulia.manifest.facts.map((f) =>
      f.id === "from_municipality" ? { ...f, value: "Lausanne" } : f,
    );
    const status = Object.fromEntries(
      evaluatePack(pack, facts).decisions.map((d) => [d.stepId, d.status]),
    );
    expect(status.change_address_same_commune).toBe("included");
    for (const id of [
      "deregister_morges",
      "deregister_other_commune",
      "deregister_dog",
      "register_lausanne",
      "register_other_commune",
      "register_dog",
    ]) {
      expect(status[id], id).toBe("excluded");
    }
  });

  it("gives Lausanne's 14-day limit for registering: 15 March 2027", () => {
    const node = giulia.layout.nodes.find(
      (n) => n.stepId === "register_lausanne",
    );
    expect(steps.get("register_lausanne")?.deadline).toEqual({
      relative_to: "move_date",
      days: 14,
    });
    expect(node?.due).toBe("2027-03-15");
  });
});
