// Co-authored-by: Claude Code <noreply@anthropic.com>
// The deterministic rules engine (ARCHITECTURE.md section 4). Pure apart from
// loadPack's file reads: no network, no clock, no randomness.
export { loadPack, type LoadPackOptions } from "./load-pack";
export {
  PackLoadError,
  type PackLoadReason,
  type PackProblem,
} from "./pack-errors";
export { checkPackReferences } from "./pack-references";
export { evaluate } from "./evaluate";
export {
  evaluateRule,
  RuleEvaluationError,
  type RuleEvaluation,
} from "./three-valued";
export {
  buildJustification,
  buildJustifications,
  type CitableSource,
  completeJustification,
  JustificationError,
  type JustificationDraft,
  type WrittenJustification,
} from "./justification";
export {
  layout,
  LayoutError,
  type LayoutErrorReason,
  layoutSteps,
} from "./layout";
