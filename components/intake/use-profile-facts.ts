// Co-authored-by: Claude Code <noreply@anthropic.com>
// Keeps the intake's facts and the browser's profile store (#36) in step
// (#56). The conversation's reducer decides what is asked; the store is what
// survives a reload and what the "What I know about you" chips show.
//
// - On mount: reads the stored facts and reports `ready`; IntakeApp starts no
//   conversation before that, so each one starts from the stored facts.
// - While a conversation runs: writes the reducer's changes to the store
//   (upsertFact / removeFact). Only a fact the conversation itself dropped is
//   removed, never one it didn't know about (see syncPlan).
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

export type SyncPlan = { upsert: ConfirmedFact[]; remove: string[] };

/**
 * What to write to the store after the conversation's facts went from
 * `previous` to `next`, given what the store holds (`stored`).
 *
 * - upsert: every fact of `next` the store doesn't hold as is;
 * - remove: facts the conversation had and dropped (edited away on a chip),
 *   if the store still holds them.
 *
 * A stored fact the conversation never had is left alone. Mirroring the
 * whole list instead deleted the user's stored facts whenever a conversation
 * started before they had loaded (#166 review).
 */
export function syncPlan(
  previous: readonly ConfirmedFact[],
  next: readonly ConfirmedFact[],
  stored: readonly ConfirmedFact[],
): SyncPlan {
  const storedById = new Map(stored.map((f) => [f.id, f]));
  const nextIds = new Set(next.map((f) => f.id));
  return {
    upsert: next.filter((f) => !same(storedById.get(f.id), f)),
    remove: previous
      .map((f) => f.id)
      .filter((id) => !nextIds.has(id) && storedById.has(id)),
  };
}

/** `stored` after `plan` is written: what this tab assumes until events arrive. */
export function applySyncPlan(
  stored: readonly ConfirmedFact[],
  plan: SyncPlan,
): ConfirmedFact[] {
  const upserts = new Map(plan.upsert.map((f) => [f.id, f]));
  const kept = stored
    .filter((f) => !plan.remove.includes(f.id))
    .map((f) => upserts.get(f.id) ?? f);
  const added = plan.upsert.filter((f) => !stored.some((s) => s.id === f.id));
  return [...kept, ...added];
}

/**
 * @param facts The reducer's confirmed facts.
 * @param active Whether a conversation runs. On the home screen nothing is
 *   written, so Start over's wipe is not undone by a late sync.
 * @returns The stored facts (the chips show these) and whether they have
 *   loaded; start a conversation only once `ready`.
 */
export function useProfileFacts(
  facts: readonly ConfirmedFact[],
  active: boolean,
  onRemoteChange: (facts: ConfirmedFact[]) => void,
): { facts: ConfirmedFact[]; ready: boolean } {
  const [stored, setStored] = useState<ConfirmedFact[]>([]);
  const [ready, setReady] = useState(false);
  /** What the store holds, as far as this tab knows: events, then our own writes. */
  const latest = useRef<ConfirmedFact[]>([]);
  /** The conversation's facts at the last sync; [] while none runs. */
  const previous = useRef<readonly ConfirmedFact[]>([]);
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
        setReady(true);
      },
      () => {
        // No storage at all: the conversation still works from memory.
        if (live) setReady(true);
      },
    );
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!active) {
      previous.current = [];
      return;
    }
    const plan = syncPlan(previous.current, facts, latest.current);
    for (const fact of plan.upsert) void upsertFact(fact).catch(noop);
    for (const id of plan.remove) void removeFact(id).catch(noop);
    previous.current = facts;
    // The writes are queued in order; until their events arrive, assume them
    // done so a quick add-then-remove is not skipped.
    latest.current = applySyncPlan(latest.current, plan);
  }, [facts, active]);

  return { facts: stored, ready };
}

function noop() {}
