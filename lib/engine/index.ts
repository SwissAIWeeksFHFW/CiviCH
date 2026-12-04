// Co-authored-by: Claude Code <noreply@anthropic.com>
// The deterministic rules engine (ARCHITECTURE.md section 4). Pure apart from
// loadPack's file reads: no network, no clock, no randomness.
export { evaluate } from "./evaluate";
export {
  evaluateRule,
  RuleEvaluationError,
  type RuleEvaluation,
} from "./three-valued";
