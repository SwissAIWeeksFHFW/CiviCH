// Co-authored-by: Claude Code <noreply@anthropic.com>
import { IntakeApp } from "@/components/intake/intake-app";
import { getPublicConfig } from "@/lib/env";

export default function Home() {
  return <IntakeApp mock={getPublicConfig().mock} />;
}
