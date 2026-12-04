// Co-authored-by: Claude Code <noreply@anthropic.com>
// Illustrative pack used by schema tests only. NOT real pack content: URLs are
// example.org, hashes are placeholders, and no fees or deadline figures are
// given because those must come from a snapshotted official source.
import type { Pack } from "../pack";

const placeholderSha = "0".repeat(64);

export const packExample = {
  id: "vd-moving",
  version: "0.1.0",
  title: "Moving within Canton Vaud",
  anchor: "move_date",
  phases: [
    { id: "before", label: "Before you move" },
    { id: "after", label: "After you move" },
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
      why: "Dogs are registered with the new commune.",
    },
  ],
  steps: [
    {
      id: "register_arrival",
      title: "Register in your new commune",
      phase: "after",
      applies_if: true,
      after: [],
      deadline: { relative_to: "move_date", days: 0 },
      office: "population_office",
      how: "in_person",
      documents: ["Residence permit"],
      subtasks: [],
      sources: ["example_arrival"],
    },
    {
      id: "register_dog",
      title: "Register your dog",
      phase: "after",
      applies_if: { "==": [{ var: "has_dog" }, true] },
      after: ["register_arrival"],
      office: "population_office",
      documents: [],
      subtasks: [],
      sources: [],
    },
  ],
  offices: {
    population_office: {
      name: "Example population office",
      url: "https://example.org/population-office",
    },
  },
  sources: [
    {
      id: "example_arrival",
      title: "Example arrival page",
      publisher: "Example publisher",
      url: "https://example.org/arrival",
      fetched: "2026-12-04",
      snapshot: "sources/example-arrival.txt",
      sha256: placeholderSha,
    },
  ],
} satisfies Pack;
