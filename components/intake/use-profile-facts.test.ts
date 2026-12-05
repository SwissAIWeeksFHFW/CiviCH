// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { ConfirmedFact } from "@/lib/schemas";
import { applySyncPlan, syncPlan } from "./use-profile-facts";

const fact = (id: string, value: ConfirmedFact["value"]): ConfirmedFact => ({
  id,
  value,
  source: "user",
  confirmed: true,
});

const route = [
  fact("from_municipality", "Morges"),
  fact("to_municipality", "Lausanne"),
];
const date = fact("move_date", "2027-04-01");

describe("syncPlan: writing the conversation's facts to the store (#56)", () => {
  it("never removes stored facts when a conversation started before they loaded", () => {
    // The #166 review case: "I'm moving" clicked before getProfile()
    // resolved, so the conversation began with no facts. Its first answer
    // must not delete what the store already holds.
    const stored = [...route, date];
    const plan = syncPlan([], [fact("permit", "C")], stored);
    expect(plan.remove).toEqual([]);
    expect(plan.upsert).toEqual([fact("permit", "C")]);
    expect(applySyncPlan(stored, plan)).toEqual([
      ...stored,
      fact("permit", "C"),
    ]);
  });

  it("removes a fact the conversation had and dropped", () => {
    const stored = [...route, date];
    const plan = syncPlan(stored, [date], stored);
    expect(plan.remove).toEqual(["from_municipality", "to_municipality"]);
    expect(plan.upsert).toEqual([]);
    expect(applySyncPlan(stored, plan)).toEqual([date]);
  });

  it("writes only facts the store doesn't hold as they are", () => {
    const stored = [...route, fact("move_date", "2027-03-01")];
    const plan = syncPlan(stored, [...route, date], stored);
    expect(plan.upsert).toEqual([date]);
    expect(plan.remove).toEqual([]);
    // An edit keeps the fact's place in the store.
    expect(applySyncPlan(stored, plan)).toEqual([...route, date]);
  });

  it("does nothing when the store already matches", () => {
    const stored = [...route, date];
    expect(syncPlan(stored, stored, stored)).toEqual({
      upsert: [],
      remove: [],
    });
  });

  it("does not ask to remove a dropped fact the store no longer has", () => {
    // Removed in another tab meanwhile: nothing left to delete here.
    expect(syncPlan([date], [], []).remove).toEqual([]);
  });
});
