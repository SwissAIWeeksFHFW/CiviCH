// Test-only pack where one fact sits behind another: dog_is_dangerous only
// matters while has_dog can still be true. It is what makes "ask only
// plan-changing facts" observable — answering has_dog=false has to take
// dog_is_dangerous off the list, not just register_dog off the board.
import type { Pack } from "@/lib/schemas";

export const cascadePack: Pack = {
  id: "vd-cascade",
  version: "0.1.0",
  title: "Cascading rules (test)",
  anchor: "move_date",
  phases: [
    { id: "before", label: "Before you move" },
    { id: "after", label: "After you arrive" },
  ],
  facts: [
    {
      id: "move_date",
      type: "date",
      question: "When do you move?",
      why: "Deadlines are counted from your moving date.",
    },
    {
      id: "has_dog",
      type: "boolean",
      question: "Are you moving with a dog?",
      why: "Dogs are registered with your new commune.",
    },
    {
      id: "dog_is_dangerous",
      type: "boolean",
      question: "Is your dog on the dangerous-breeds list?",
      why: "Those breeds need a separate cantonal permit.",
    },
    {
      id: "has_car",
      type: "boolean",
      question: "Do you own a car?",
      why: "A vehicle's registration follows your address.",
    },
  ],
  steps: [
    {
      id: "register_dog",
      title: "Register your dog",
      phase: "after",
      applies_if: { "==": [{ var: "has_dog" }, true] },
      after: [],
      // The only dated step: once it is excluded, no date is worth asking for.
      deadline: { relative_to: "move_date", days: 14 },
      office: "commune",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
    {
      id: "dangerous_dog_permit",
      title: "Apply for a dangerous-breed permit",
      phase: "after",
      applies_if: {
        and: [
          { "==": [{ var: "has_dog" }, true] },
          { "==": [{ var: "dog_is_dangerous" }, true] },
        ],
      },
      after: ["register_dog"],
      office: "canton",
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
      office: "canton",
      documents: [],
      subtasks: [],
      sources: ["example_source"],
    },
  ],
  offices: {
    commune: { name: "Contrôle des habitants" },
    canton: { name: "Canton de Vaud" },
  },
  sources: [
    {
      id: "example_source",
      title: "Example source",
      publisher: "Example publisher",
      url: "https://example.org/source",
      fetched: "2026-12-04",
      snapshot: "sources/example.txt",
      sha256: "0".repeat(64),
    },
  ],
};
