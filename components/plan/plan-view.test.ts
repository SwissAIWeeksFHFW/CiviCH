// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { PlanResultSchema } from "@/lib/schemas";
import giuliaPlanJson from "@/fixtures/giulia-plan.json";
import { giuliaOffices, giuliaSources, giuliaSteps } from "./giulia-demo";
import {
  buildPlanView,
  daysBetween,
  sourceHost,
  type TimelineStep,
} from "./plan-view";

const plan = PlanResultSchema.parse(giuliaPlanJson);
const base = {
  layout: plan.layout,
  cards: plan.cards,
  steps: giuliaSteps,
  progress: {},
  evaluation: plan.evaluation,
  offices: giuliaOffices,
  sources: giuliaSources,
  anchorDate: "2027-03-01",
  today: "2026-12-04",
};
const stepsOf = (items: ReturnType<typeof buildPlanView>["items"]) =>
  items.filter((i): i is TimelineStep => i.kind === "step");

describe("buildPlanView", () => {
  it("keeps PlanLayout's order and numbers the steps 1..n", () => {
    const view = buildPlanView(base);
    expect(stepsOf(view.items).map((s) => [s.number, s.stepId])).toEqual(
      plan.layout.phases.flatMap((p) => p.stepIds).map((id, i) => [i + 1, id]),
    );
    expect(view.total).toBe(7);
  });

  it("puts moving day before the first phase dated on or after it, skipping undated phases", () => {
    const kinds = buildPlanView(base).items.map((i) =>
      i.kind === "step" ? "step" : i.kind === "phase" ? i.id : i.kind,
    );
    expect(kinds).toEqual([
      "before_move",
      "step",
      "step",
      "step",
      "moving_day",
      "after_move",
      "step",
      "step",
      "step",
      "step",
    ]);
  });

  it("hides moving day when the anchor date is unknown", () => {
    const view = buildPlanView({ ...base, anchorDate: null });
    expect(view.items.some((i) => i.kind === "moving_day")).toBe(false);
  });

  it("marks done steps and makes the first open step 'next up'", () => {
    const view = buildPlanView({
      ...base,
      progress: { forward_mail: "done" },
    });
    const statuses = stepsOf(view.items).map((s) => s.status);
    expect(statuses.slice(0, 3)).toEqual(["done", "next", "todo"]);
    expect(view.done).toBe(1);
  });

  it("marks unverified steps with their office and never makes them 'next up'", () => {
    const steps = stepsOf(buildPlanView(base).items);
    const permit = steps.find((s) => s.stepId === "renew_permit");
    expect(permit).toMatchObject({
      unverified: true,
      status: "todo",
      office: giuliaOffices[giuliaSteps.renew_permit?.office ?? ""]?.name,
    });
    expect(steps.filter((s) => s.unverified).map((s) => s.stepId)).toEqual([
      "renew_permit",
    ]);

    // Everything before it done: next up skips it to the following step.
    const before = steps.slice(0, steps.indexOf(permit!));
    const view = buildPlanView({
      ...base,
      progress: Object.fromEntries(before.map((s) => [s.stepId, "done"])),
    });
    const after = stepsOf(view.items);
    expect(after.find((s) => s.status === "next")?.stepId).toBe(
      after[before.length + 1]?.stepId,
    );
  });

  it("counts days to the due date and flags overdue steps", () => {
    const later = buildPlanView({ ...base, today: "2027-03-20" });
    const register = stepsOf(later.items).find(
      (s) => s.stepId === "register_lausanne",
    );
    expect(register).toMatchObject({ daysLeft: -5, overdue: true });

    const done = buildPlanView({
      ...base,
      today: "2027-03-20",
      progress: { register_lausanne: "done" },
    });
    expect(
      stepsOf(done.items).find((s) => s.stepId === "register_lausanne")
        ?.overdue,
    ).toBe(false);
  });

  it("gives each phase the range of its due dates", () => {
    const phases = buildPlanView(base).items.filter((i) => i.kind === "phase");
    expect(phases.map((p) => p.kind === "phase" && p.range)).toEqual([
      null,
      { from: "2027-03-15", to: "2027-03-16" },
    ]);
  });

  it("takes titles and fees from the pack and summaries from the cards", () => {
    const mail = stepsOf(buildPlanView(base).items)[0];
    expect(mail).toMatchObject({
      title: giuliaSteps.forward_mail?.title,
      summary: plan.cards.forward_mail?.summary,
      fee: { chf: 35 },
    });
  });

  it("lists not-needed steps with their title and reason", () => {
    expect(buildPlanView(base).notNeeded).toEqual([
      {
        stepId: "enrol_school",
        title: giuliaSteps.enrol_school?.title,
        reason: plan.layout.notNeeded[0]?.reason,
      },
    ]);
  });
});

describe("expanded card and official sources (#112 part 2)", () => {
  const steps = stepsOf(buildPlanView(base).items);
  const step = (id: string) => steps.find((s) => s.stepId === id);

  it("takes what to do, papers and how from the pack, why from the card", () => {
    const register = step("register_lausanne");
    const pack = giuliaSteps.register_lausanne;
    expect(register).toMatchObject({
      subtasks: pack?.subtasks,
      documents: pack?.documents,
      how: pack?.how ?? null,
      why: plan.cards.register_lausanne?.why.conclusion,
    });
  });

  it("links the page the card's quote comes from", () => {
    const quoted = plan.cards.register_lausanne?.why.evidence[0]?.source_id;
    const source = giuliaSources.find((s) => s.id === quoted);
    expect(step("register_lausanne")?.source).toEqual({
      title: source?.title,
      url: source?.url,
      host: source ? sourceHost(source.url) : undefined,
    });
  });

  it("says 'checked' only for rule-checked steps whose quotes matched", () => {
    expect(step("register_lausanne")?.checked).toBe(true);
    expect(step("renew_permit")?.checked).toBe(false);
    const noEngine = stepsOf(
      buildPlanView({ ...base, evaluation: null }).items,
    );
    expect(noEngine.some((s) => s.checked)).toBe(false);
  });

  it("lists one official page per step, in step order", () => {
    const view = buildPlanView(base);
    expect(view.sources.map((s) => s.number)).toEqual(
      stepsOf(view.items)
        .filter((s) => s.source)
        .map((s) => s.number),
    );
    expect(view.sources.length).toBeGreaterThan(0);
    for (const row of view.sources) {
      expect(row.source.url).toMatch(/^https:\/\//);
    }
  });

  it("leaves the source out when the pack's sources are not given", () => {
    const view = buildPlanView({ ...base, sources: undefined });
    expect(view.sources).toEqual([]);
    expect(stepsOf(view.items).every((s) => s.source === null)).toBe(true);
  });

  it("shortens hosts for link labels", () => {
    expect(sourceHost("https://www.lausanne.ch/prestations")).toBe(
      "lausanne.ch",
    );
    expect(sourceHost("https://post.ch/en")).toBe("post.ch");
  });
});

describe("daysBetween", () => {
  it("counts calendar days across months", () => {
    expect(daysBetween("2027-02-27", "2027-03-01")).toBe(2);
    expect(daysBetween("2027-03-01", "2027-02-27")).toBe(-2);
  });
});
