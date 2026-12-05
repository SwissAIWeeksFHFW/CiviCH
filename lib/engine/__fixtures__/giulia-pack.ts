// Co-authored-by: Claude Code <noreply@anthropic.com>
// Test-only pack carrying the rules behind the Giulia rows in
// fixtures/giulia-plan.json, so evaluate() can be checked against the plan the
// UI tracks build against. The rules mirror packs/vd-moving/pack.yaml; the source is a
// placeholder (example.org, zero hash) because this file never reads snapshots.
import type { Pack } from "@/lib/schemas";

const placeholderSha = "0".repeat(64);

/** Step order matches fixtures/giulia-plan.json's decisions. */
export const giuliaPack: Pack = {
  id: "vd-giulia",
  version: "0.1.0",
  title: "Moving within Canton Vaud (test rules)",
  anchor: "move_date",
  phases: [
    { id: "before", label: "Before you move" },
    { id: "after", label: "After you arrive" },
  ],
  facts: [
    {
      id: "from_municipality",
      type: "municipality",
      question: "Which commune are you leaving?",
      why: "You deregister with the commune you leave.",
    },
    {
      id: "to_municipality",
      type: "municipality",
      question: "Which commune are you moving to?",
      why: "You register with the commune you move to.",
    },
    {
      id: "move_date",
      type: "date",
      question: "When do you move?",
      why: "Every deadline is counted from your moving date.",
    },
    {
      id: "permit",
      type: "choice",
      question: "Which residence permit do you hold?",
      why: "Permit holders deal with the cantonal population service.",
      options: ["B", "C", "L", "none"],
    },
    {
      id: "permit_expires_soon",
      type: "boolean",
      question: "Does your permit expire within 3 months?",
      why: "A permit expiring soon is renewed with your new address.",
    },
    {
      id: "has_car",
      type: "boolean",
      question: "Do you own a car?",
      why: "A vehicle's registration follows your address.",
    },
    {
      id: "has_dog",
      type: "boolean",
      question: "Are you moving with a dog?",
      why: "Dogs are registered with your new commune.",
    },
    {
      id: "has_children",
      type: "boolean",
      question: "Are children moving with you?",
      why: "Children are enrolled at a school in the new commune.",
    },
  ],
  steps: [
    {
      id: "forward_mail",
      title: "Set up mail forwarding",
      phase: "before",
      applies_if: true,
      after: [],
      deadline: { relative_to: "move_date", days: -6 },
      office: "post",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "health_insurer",
      title: "Tell your health insurer",
      phase: "before",
      applies_if: true,
      after: [],
      office: "insurer",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "deregister_morges",
      title: "Deregister from your old commune",
      phase: "before",
      applies_if: {
        and: [
          { "==": [{ var: "from_municipality" }, "Morges"] },
          { "!=": [{ var: "from_municipality" }, { var: "to_municipality" }] },
        ],
      },
      after: [],
      office: "old_commune",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "register_lausanne",
      title: "Register in your new commune",
      phase: "after",
      applies_if: {
        and: [
          { "==": [{ var: "to_municipality" }, "Lausanne"] },
          { "!=": [{ var: "from_municipality" }, { var: "to_municipality" }] },
        ],
      },
      after: ["deregister_morges"],
      deadline: { relative_to: "move_date", days: 14 },
      office: "new_commune",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "renew_permit",
      title: "Renew your residence permit",
      phase: "after",
      // Undecidable for Giulia: her permit is a B, but its expiry is unknown,
      // so the second operand is unknown and `and` cannot settle.
      applies_if: {
        and: [
          { in: [{ var: "permit" }, ["B", "L"]] },
          { "==": [{ var: "permit_expires_soon" }, true] },
        ],
      },
      after: [],
      office: "spop",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "update_vehicle",
      title: "Update your vehicle registration",
      phase: "after",
      applies_if: { "==": [{ var: "has_car" }, true] },
      after: [],
      deadline: { relative_to: "move_date", days: 14 },
      office: "san",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "register_dog",
      title: "Register your dog",
      phase: "after",
      applies_if: {
        and: [
          { "==": [{ var: "has_dog" }, true] },
          { "==": [{ var: "to_municipality" }, "Lausanne"] },
          { "!=": [{ var: "from_municipality" }, { var: "to_municipality" }] },
        ],
      },
      after: [],
      deadline: { relative_to: "move_date", days: 15 },
      office: "new_commune",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "enrol_school",
      title: "Enrol your children at school",
      phase: "after",
      applies_if: { "==": [{ var: "has_children" }, true] },
      after: [],
      office: "new_commune",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
  ],
  offices: {
    post: { name: "Swiss Post" },
    insurer: { name: "Your health insurer" },
    old_commune: { name: "Contrôle des habitants, Morges" },
    new_commune: { name: "Office de la population, Lausanne" },
    spop: { name: "Service de la population" },
    san: { name: "Service des automobiles et de la navigation" },
  },
  sources: [
    {
      id: "example_source",
      title: "Example source",
      publisher: "Example publisher",
      url: "https://example.org/arrival",
      fetched: "2026-12-04",
      snapshot: "sources/example.txt",
      sha256: placeholderSha,
    },
  ],
};
