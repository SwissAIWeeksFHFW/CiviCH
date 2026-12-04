// Co-authored-by: Claude Code <noreply@anthropic.com>
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createProfileStore,
  DB_NAME,
  indexedDbStorage,
  memoryStorage,
  type ProfileChangedEvent,
} from "@/lib/profile-store";
import type { Fact } from "@/lib/schemas";

const fact = (id: string, value: Fact["value"], confirmed = true): Fact => ({
  id,
  value,
  source: "user",
  confirmed,
});

const T0 = new Date("2026-12-04T10:00:00.000Z");

/** A store over a fresh, isolated IndexedDB with a fixed clock. */
function setup() {
  const factory = new IDBFactory();
  let time = T0.getTime();
  const now = () => new Date((time += 1000));
  const open = () =>
    createProfileStore({ storage: indexedDbStorage(factory), now });
  const store = open();
  const events: ProfileChangedEvent[] = [];
  store.subscribe((e) => events.push(e));
  return { factory, store, open, events };
}

const databases = async (factory: IDBFactory) =>
  (await factory.databases()).map((d) => d.name);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("profile store: facts", () => {
  it("starts with an empty profile", async () => {
    const { store } = setup();
    expect(await store.getProfile()).toEqual({
      facts: [],
      progress: {},
      updatedAt: "2026-12-04T10:00:01.000Z",
    });
    expect(store.persistent).toBe(true);
  });

  it("adds a fact and keeps it in IndexedDB across reloads", async () => {
    const { store, open } = setup();
    await store.upsertFact(fact("move_date", "2027-03-01"));

    const reloaded = await open().getProfile();
    expect(reloaded.facts).toEqual([fact("move_date", "2027-03-01")]);
  });

  it("edits a fact in place, keeping the order of facts", async () => {
    const { store } = setup();
    await store.upsertFact(fact("has_dog", false));
    await store.upsertFact(fact("has_car", true));
    const profile = await store.upsertFact(fact("has_dog", true));

    expect(profile.facts).toEqual([
      fact("has_dog", true),
      fact("has_car", true),
    ]);
  });

  it("deletes a fact", async () => {
    const { store, open } = setup();
    await store.upsertFact(fact("has_dog", true));
    await store.upsertFact(fact("has_car", true));
    await store.removeFact("has_dog");

    expect((await open().getProfile()).facts).toEqual([fact("has_car", true)]);
  });

  it("rejects a fact that does not match the schema, saving nothing", async () => {
    const { store, events } = setup();
    const bad = { id: "x", value: { nested: true }, source: "user" } as never;
    await expect(store.upsertFact(bad)).rejects.toThrow();
    expect((await store.getProfile()).facts).toEqual([]);
    expect(events).toEqual([]);
  });

  it("applies concurrent edits in call order without losing any", async () => {
    const { store, open } = setup();
    await Promise.all([
      store.upsertFact(fact("a", 1)),
      store.upsertFact(fact("b", 2)),
      store.upsertFact(fact("a", 3)),
      store.removeFact("b"),
    ]);
    expect((await open().getProfile()).facts).toEqual([fact("a", 3)]);
  });
});

describe("profile store: profile-changed", () => {
  it("fires with the old and the new fact", async () => {
    const { store, events } = setup();
    await store.upsertFact(fact("has_dog", false));
    await store.upsertFact(fact("has_dog", true));
    await store.removeFact("has_dog");

    expect(events.map((e) => e.fact)).toEqual([
      { id: "has_dog", old: null, new: fact("has_dog", false) },
      {
        id: "has_dog",
        old: fact("has_dog", false),
        new: fact("has_dog", true),
      },
      { id: "has_dog", old: fact("has_dog", true), new: null },
    ]);
    expect(events.every((e) => e.type === "profile-changed")).toBe(true);
    expect(events[1]?.previous.facts).toEqual([fact("has_dog", false)]);
    expect(events[1]?.profile.facts).toEqual([fact("has_dog", true)]);
  });

  it("fires when a fact is confirmed (same value, confirmed flips)", async () => {
    const { store, events } = setup();
    await store.upsertFact(fact("permit", "B", false));
    await store.upsertFact(fact("permit", "B", true));
    expect(events[1]?.fact?.new?.confirmed).toBe(true);
  });

  it("does not fire or save when nothing changes", async () => {
    const { store, events } = setup();
    await store.upsertFact(fact("has_dog", true));
    const before = await store.getProfile();
    await store.upsertFact(fact("has_dog", true));
    await store.removeFact("unknown");
    await store.setStepDone("register_dog", false);

    expect(events).toHaveLength(1);
    expect(await store.getProfile()).toEqual(before);
  });

  it("stops calling a listener after unsubscribe", async () => {
    const { store } = setup();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    await store.upsertFact(fact("a", 1));
    unsubscribe();
    await store.upsertFact(fact("a", 2));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("still saves and notifies others when a listener throws", async () => {
    const { store, open, events } = setup();
    const failure = new Error("listener failed");
    const errors: unknown[] = [];
    const onError = (e: unknown) => errors.push(e);
    process.on("uncaughtException", onError);
    store.subscribe(() => {
      throw failure;
    });
    await store.upsertFact(fact("a", 1));
    await new Promise((r) => setTimeout(r, 0));
    process.off("uncaughtException", onError);

    expect(events).toHaveLength(1);
    expect((await open().getProfile()).facts).toEqual([fact("a", 1)]);
    expect(errors).toEqual([failure]);
  });
});

describe("profile store: progress and procedure", () => {
  it("marks a step done and back to to-do", async () => {
    const { store, open } = setup();
    await store.setStepDone("register_lausanne", true);
    expect((await open().getProfile()).progress).toEqual({
      register_lausanne: "done",
    });
    await store.setStepDone("register_lausanne", false);
    expect((await open().getProfile()).progress).toEqual({
      register_lausanne: "todo",
    });
  });

  it("sets and clears the procedure", async () => {
    const { store } = setup();
    const procedure = {
      packId: "vd-moving",
      restatement: "Moving to Lausanne",
    };
    expect((await store.setProcedure(procedure)).procedure).toEqual(procedure);
    expect((await store.setProcedure(null)).procedure).toBeUndefined();
  });

  it("stamps updatedAt on every saved change", async () => {
    const { store } = setup();
    const first = await store.upsertFact(fact("a", 1));
    const second = await store.setStepDone("s", true);
    expect(second.updatedAt > first.updatedAt).toBe(true);
  });
});

describe("profile store: forget me (clear)", () => {
  it("deletes the IndexedDB database and starts empty", async () => {
    const { factory, store, open, events } = setup();
    await store.upsertFact(fact("move_date", "2027-03-01"));
    await store.setStepDone("forward_mail", true);
    expect(await databases(factory)).toContain(DB_NAME);

    const cleared = await store.forgetMe();

    expect(cleared.facts).toEqual([]);
    expect(cleared.progress).toEqual({});
    expect(await databases(factory)).not.toContain(DB_NAME);
    expect(events.at(-1)?.profile).toEqual(cleared);
    expect(events.at(-1)?.previous.facts).toHaveLength(1);
    expect((await open().getProfile()).facts).toEqual([]);
  });

  it("keeps working after forget me", async () => {
    const { store, open } = setup();
    await store.upsertFact(fact("a", 1));
    await store.forgetMe();
    await store.upsertFact(fact("b", 2));
    expect((await open().getProfile()).facts).toEqual([fact("b", 2)]);
  });
});

describe("profile store: storage", () => {
  it("drops a stored record that no longer matches the schema", async () => {
    const storage = memoryStorage();
    await storage.write({ facts: "broken" } as never);
    const store = createProfileStore({ storage, now: () => T0 });
    expect((await store.getProfile()).facts).toEqual([]);
  });

  it("falls back to memory when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = createProfileStore();
    expect(store.persistent).toBe(false);
    await store.upsertFact(fact("a", 1));
    expect((await store.getProfile()).facts).toEqual([fact("a", 1)]);
    vi.unstubAllGlobals();
  });
});

describe("profile store: privacy", () => {
  it("never makes a network request", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { store } = setup();
    await store.upsertFact(fact("nationality", "IT"));
    await store.setProcedure({ packId: "vd-moving", restatement: "Moving" });
    await store.setStepDone("forward_mail", true);
    await store.removeFact("nationality");
    await store.forgetMe();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
