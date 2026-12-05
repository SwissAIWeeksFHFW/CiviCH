// Co-authored-by: Claude Code <noreply@anthropic.com>
// Run the /api/plan stream for a request: a new request (other facts) aborts
// the one in flight, and retry() sends the same request again.
"use client";

import { useCallback, useEffect, useReducer, useState } from "react";
import { type PlanRequest, PlanRequestSchema } from "@/lib/schemas";
import { streamPlan } from "./plan-api";
import {
  initialPlanStream,
  planStreamReducer,
  type PlanStreamState,
} from "./plan-stream";

export function usePlanStream(request: PlanRequest | null): {
  state: PlanStreamState;
  retry: () => void;
} {
  const [state, dispatch] = useReducer(planStreamReducer, initialPlanStream);
  const [attempt, setAttempt] = useState(0);
  // Same facts → same key → no new request on re-render.
  const key = request ? JSON.stringify(request) : null;

  useEffect(() => {
    if (key === null) return;
    const body = PlanRequestSchema.parse(JSON.parse(key));
    const controller = new AbortController();
    dispatch({ type: "start" });
    streamPlan(
      body,
      (event) => dispatch({ type: "event", event }),
      controller.signal,
    ).then(
      (failure) =>
        dispatch(failure ? { type: "failed", failure } : { type: "end" }),
      // Aborted: a newer request or the board went away.
      () => undefined,
    );
    return () => controller.abort();
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
