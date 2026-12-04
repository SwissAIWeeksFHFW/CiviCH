// Co-authored-by: Claude Code <noreply@anthropic.com>
// Placeholder landing page from the scaffold (#24). Track A replaces it with the
// intake landing (#45) and app shell (#30); its strings move to the message catalogue then.
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-4 px-6 py-24">
      <h1 className="text-3xl font-semibold tracking-tight">CiviCH</h1>
      <p className="text-lg text-muted-foreground">
        Describe your civic procedure in your own words and get a step-by-step
        plan, with every step traced to an official source.
      </p>
    </main>
  );
}
