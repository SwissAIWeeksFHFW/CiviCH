// Co-authored-by: Claude Code <noreply@anthropic.com>
// Pack questions arrive in the pack's language (French for vd-moving); the
// chat shows them in English from the message catalogue. Only the wording
// changes: fact id, type and option values stay the pack's, so answers are
// still checked against the pack.
import { messages } from "@/lib/i18n/messages";
import type { Question } from "@/lib/schemas";

type Wording = {
  text: string;
  why: string;
  options?: Record<string, string>;
};

const catalogue: Record<string, Wording | undefined> = messages.questions;

export function localizeQuestion(question: Question): Question {
  const wording = catalogue[question.factId];
  if (!wording) return question;
  return {
    ...question,
    text: wording.text,
    why: wording.why,
    ...(question.options && {
      options: question.options.map((o) => ({
        ...o,
        label: wording.options?.[o.value] ?? o.label,
      })),
    }),
  };
}
