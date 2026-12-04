// The deterministic rules engine (ARCHITECTURE.md section 4). Pure apart from
// loadPack's file reads: no network, no clock, no randomness.
//
// Server-side only: this barrel reaches node:fs through loadPack, so UI code
// imports what it needs directly (e.g. "@/lib/facts"), never from here.
export { evaluate } from "./evaluate";
export {
  buildJustification,
  buildJustifications,
  type JustificationDraft,
  JustificationDraftSchema,
  JustificationError,
  type JustificationErrorReason,
} from "./justification";
export {
  layout,
  LayoutError,
  type LayoutErrorReason,
  layoutSteps,
} from "./layout";
export { loadPack, type LoadPackOptions } from "./load-pack";
export {
  loadSourceSet,
  type LoadedSourceSet,
  type LoadSourceSetOptions,
} from "./load-source-set";
export { nextQuestions } from "./next-questions";
export {
  PackLoadError,
  type PackLoadReason,
  type PackProblem,
} from "./pack-errors";
export { checkPackReferences } from "./pack-references";
export {
  evaluateRule,
  RuleEvaluationError,
  type RuleEvaluation,
} from "./three-valued";
