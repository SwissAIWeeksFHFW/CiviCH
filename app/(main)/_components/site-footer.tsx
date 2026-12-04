// Co-authored-by: Claude Code <noreply@anthropic.com>
// Home footer from Figma v2 (36:135). The design's "Nothing you type is
// stored" is a trust claim: it comes from config with the trust line (#59),
// never hard-coded (non-negotiable 6).
import { messages } from "@/lib/i18n/messages";

export function SiteFooter() {
  const t = messages.footer;
  return (
    <footer className="flex shrink-0 justify-center px-6 pb-7 text-sm leading-[1.4] text-subtle-foreground">
      <p>
        {t.free} · {t.languages}
      </p>
    </footer>
  );
}
