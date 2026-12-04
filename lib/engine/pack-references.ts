// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { Pack } from "@/lib/schemas";
import type { PackProblem } from "./pack-errors";

/**
 * Cross-reference checks the Zod `Pack` schema cannot express, from
 * ARCHITECTURE.md section 8: ids are unique; every `phase`, `office`, `source`
 * and `after` reference resolves; the `after` graph is acyclic; a step's
 * predecessors sit in the same or an earlier phase; every JSONLogic `var` is a
 * declared fact; the anchor and every deadline count from a declared date fact.
 *
 * Pure: shape only, no file access. Returns every problem found, in a stable
 * order, so the message is the same for the same pack.
 */
export function checkPackReferences(pack: Pack): PackProblem[] {
  const problems: PackProblem[] = [];

  const phaseIndex = indexUnique(
    pack.phases.map((phase) => phase.id),
    "phases",
    problems,
  );
  const factIndex = indexUnique(
    pack.facts.map((fact) => fact.id),
    "facts",
    problems,
  );
  const stepIndex = indexUnique(
    pack.steps.map((step) => step.id),
    "steps",
    problems,
  );
  const sourceIndex = indexUnique(
    pack.sources.map((source) => source.id),
    "sources",
    problems,
  );

  const dateFactIds = new Set(
    pack.facts.filter((fact) => fact.type === "date").map((fact) => fact.id),
  );

  // The anchor dates every deadline, so it has to be a date fact.
  if (!factIndex.has(pack.anchor)) {
    problems.push({
      path: "anchor",
      message: `unknown fact "${pack.anchor}"`,
    });
  } else if (!dateFactIds.has(pack.anchor)) {
    problems.push({
      path: "anchor",
      message: `fact "${pack.anchor}" must be of type "date"`,
    });
  }

  // A choice fact without options cannot be turned into an answer widget.
  for (const [index, fact] of pack.facts.entries()) {
    if (fact.type === "choice" && fact.options === undefined) {
      problems.push({
        path: `facts[${index}].options`,
        message: `fact "${fact.id}" is of type "choice" and must list options`,
      });
    }
  }

  for (const [index, step] of pack.steps.entries()) {
    const at = (field: string) => `steps[${index}].${field}`;

    if (!phaseIndex.has(step.phase)) {
      problems.push({
        path: at("phase"),
        message: `unknown phase "${step.phase}"`,
      });
    }

    if (!Object.hasOwn(pack.offices, step.office)) {
      problems.push({
        path: at("office"),
        message: `unknown office "${step.office}"`,
      });
    }

    for (const [sourceAt, sourceId] of step.sources.entries()) {
      if (!sourceIndex.has(sourceId)) {
        problems.push({
          path: at(`sources[${sourceAt}]`),
          message: `unknown source "${sourceId}"`,
        });
      }
    }

    for (const [afterAt, afterId] of step.after.entries()) {
      const path = at(`after[${afterAt}]`);
      if (afterId === step.id) {
        problems.push({ path, message: "a step cannot come after itself" });
        continue;
      }
      if (!stepIndex.has(afterId)) {
        problems.push({ path, message: `unknown step "${afterId}"` });
        continue;
      }
      // Phase order is the board's column order, so a dependency may never
      // sit in a later column than the step that waits for it.
      const stepPhase = phaseIndex.get(step.phase);
      const afterStep = pack.steps[stepIndex.get(afterId) ?? -1];
      const afterPhase =
        afterStep === undefined ? undefined : phaseIndex.get(afterStep.phase);
      if (
        stepPhase !== undefined &&
        afterPhase !== undefined &&
        afterPhase > stepPhase
      ) {
        problems.push({
          path,
          message: `step "${afterId}" is in a later phase ("${afterStep?.phase}") than "${step.id}" ("${step.phase}")`,
        });
      }
    }

    if (step.deadline !== undefined) {
      const { relative_to: relativeTo } = step.deadline;
      if (!factIndex.has(relativeTo)) {
        problems.push({
          path: at("deadline.relative_to"),
          message: `unknown fact "${relativeTo}"`,
        });
      } else if (!dateFactIds.has(relativeTo)) {
        problems.push({
          path: at("deadline.relative_to"),
          message: `fact "${relativeTo}" must be of type "date"`,
        });
      }
    }

    // nextQuestions() can only ask about declared facts, so a rule that reads
    // anything else can never be decided.
    for (const name of collectVars(step.applies_if)) {
      if (!factIndex.has(name)) {
        problems.push({
          path: at("applies_if"),
          message:
            name === ""
              ? 'var "" reads the whole fact set; name a fact instead'
              : `unknown fact "${name}"`,
        });
      }
    }
  }

  problems.push(...findAfterCycles(pack));
  return problems;
}

/** Maps each id to its position, reporting duplicates under `<field>[<i>].id`. */
function indexUnique(
  ids: readonly string[],
  field: string,
  problems: PackProblem[],
): Map<string, number> {
  const index = new Map<string, number>();
  for (const [at, id] of ids.entries()) {
    const first = index.get(id);
    if (first !== undefined) {
      problems.push({
        path: `${field}[${at}].id`,
        message: `duplicate id "${id}", first used at ${field}[${first}]`,
      });
      continue;
    }
    index.set(id, at);
  }
  return index;
}

/**
 * Reports one problem per cycle in the `after` graph, naming the cycle, so the
 * layout step can assume a DAG. Unknown `after` ids are reported elsewhere and
 * ignored here.
 */
function findAfterCycles(pack: Pack): PackProblem[] {
  const afterById = new Map(
    pack.steps.map((step) => [step.id, step.after] as const),
  );
  const atById = new Map(pack.steps.map((step, at) => [step.id, at] as const));

  const problems: PackProblem[] = [];
  const state = new Map<string, "visiting" | "done">();
  const reported = new Set<string>();

  const visit = (id: string, stack: string[]): void => {
    const seen = state.get(id);
    if (seen === "done") return;
    if (seen === "visiting") {
      const start = stack.indexOf(id);
      const cycle = stack.slice(start === -1 ? 0 : start);
      // One report per cycle, whichever step we happened to enter it from.
      const key = [...cycle].sort().join("\u0000");
      if (!reported.has(key)) {
        reported.add(key);
        const first = cycle[0] ?? id;
        problems.push({
          path: `steps[${atById.get(first) ?? 0}].after`,
          message: `cycle in "after": ${[...cycle, first].join(" → ")}`,
        });
      }
      return;
    }

    state.set(id, "visiting");
    stack.push(id);
    for (const next of afterById.get(id) ?? []) {
      if (next !== id && afterById.has(next)) visit(next, stack);
    }
    stack.pop();
    state.set(id, "done");
  };

  for (const step of pack.steps) visit(step.id, []);
  return problems;
}

/**
 * Every fact name a JSONLogic expression reads. `{"var": "has_dog"}` and
 * `{"var": ["has_dog", false]}` both read `has_dog`; the fallback branch of the
 * array form is walked too.
 */
function collectVars(expr: unknown): Set<string> {
  const names = new Set<string>();
  walk(expr, names);
  return names;
}

function walk(expr: unknown, names: Set<string>): void {
  if (Array.isArray(expr)) {
    for (const item of expr) walk(item, names);
    return;
  }
  if (expr === null || typeof expr !== "object") return;

  for (const [operator, operand] of Object.entries(expr)) {
    if (operator !== "var") {
      walk(operand, names);
      continue;
    }
    if (typeof operand === "string") {
      names.add(operand);
      continue;
    }
    if (Array.isArray(operand)) {
      const [name, ...fallback] = operand;
      if (typeof name === "string") names.add(name);
      for (const item of fallback) walk(item, names);
      continue;
    }
    // A computed var name (`{"var": {"cat": [...]}}`) cannot be checked
    // statically; walk it so nested vars are still found.
    walk(operand, names);
  }
}
