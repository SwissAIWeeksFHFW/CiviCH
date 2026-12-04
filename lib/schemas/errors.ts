// Co-authored-by: Claude Code <noreply@anthropic.com>
import { z } from "zod";

/** Error codes from ARCHITECTURE.md section 6. */
export const ErrorCodeSchema = z.enum([
  "invalid_request",
  "unknown_pack",
  "image_too_large",
  "model_output_invalid",
  "facts_unconfirmed",
  "apertus_error",
  "apertus_unavailable",
  "apertus_timeout",
  "internal_error",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

/** Body of every route handler error response. No stack traces, no user data. */
export const ApiErrorSchema = z.object({
  error: z.object({ code: ErrorCodeSchema, message: z.string() }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
