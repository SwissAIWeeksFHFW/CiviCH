// Co-authored-by: Claude Code <noreply@anthropic.com>
// Keeps the intake's facts and the browser's profile store (#36) in step
// (#56). The conversation's reducer decides what is asked; the store is what
// survives a reload and what the "What I know about you" chips show.
//
// - On mount: reads the stored facts, so a new conversation starts from them.
// - While a conversation runs: mirrors the reducer's facts into the store
//   (upsertFact / removeFact), so the store holds exactly what is on screen.
// - On every profile-changed: updates `stored` (the chips read it); a change
//   made in another tab is handed to `onRemoteChange`.
"use client";

import { useEffect, useRef, useState } from "react";
import {
  getProfile,
  removeFact,
  subscribe,
  upsertFact,
} from "@/lib/profile-store";
import {
  ConfirmedFactSchema,
  type ConfirmedFact,
  type Fact,
} from "@/lib/schemas";

/** Only confirmed facts count (non-negotiable 3). */
function confirmedFacts(facts: readonly Fact[]): ConfirmedFact[] {
  return facts.flatMap((f) => {
    const parsed = ConfirmedFactSchema.safeParse(f);
    return parsed.success ? [parsed.data] : [];
  });
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * @param facts The reducer's confirmed facts.
 * @param active Whether a conversation runs. On the home screen nothing is
 *   written, so Start over's wipe is not undone by a late sync.
 */
export function useProfileFacts(
  facts: readonly ConfirmedFact[],
  active: boolean,
  onRemoteChange: (facts: ConfirmedFact[]) => void,
): ConfirmedFact[] {
  const [stored, setStored] = useState<ConfirmedFact[]>([]);
  /** What the store holds, as far as this tab knows: events, then our own writes. */
  const latest = useRef<ConfirmedFact[]>([]);
  const remote = useRef(onRemoteChange);
  useEffect(() => {
    remote.current = onRemoteChange;
  });

  useEffect(() => {
    let live = true;
    const unsubscribe = subscribe((event) => {
      const next = confirmedFacts(event.profile.facts);
      latest.current = next;
      setStored(next);
      if (event.remote) remote.current(next);
    });
    getProfile().then(
      (profile) => {
        if (!live) return;
        const next = confirmedFacts(profile.facts);
        latest.current = next;
        setStored(next);
      },
      () => {
        // No storage at all: the conversation still works from memory.
      },
    );
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const byId = new Map(latest.current.map((f) => [f.id, f]));
    const ids = new Set(facts.map((f) => f.id));
    for (const fact of facts) {
      if (!same(byId.get(fact.id), fact)) void upsertFact(fact).catch(noop);
    }
    for (const fact of latest.current) {
      if (!ids.has(fact.id)) void removeFact(fact.id).catch(noop);
    }
    // The writes are queued in order; until their events arrive, assume them
    // done so a quick add-then-remove is not skipped.
    latest.current = [...facts];
  }, [facts, active]);

  return stored;
}

function noop() {}
