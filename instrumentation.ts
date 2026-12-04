// Co-authored-by: Claude Code <noreply@anthropic.com>
// Runs once when a Next.js server starts: validate the environment so a
// misconfigured server fails at startup instead of on the first request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getServerEnv } = await import("@/lib/env");
  getServerEnv();
}
