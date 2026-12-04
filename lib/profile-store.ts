// Co-authored-by: Claude Code <noreply@anthropic.com>
// The user's profile (facts, procedure, step progress), kept only in the
// browser's IndexedDB (ARCHITECTURE.md section 10). This module never makes a
// network request: facts leave the device only in the bodies of the explicit
// /api/intake, /api/plan and /api/ask calls that components make themselves.
import {
  type Fact,
  FactSchema,
  type Profile,
  ProfileSchema,
} from "@/lib/schemas";

/** Emitted after every change that was saved. */
export type ProfileChangedEvent = {
  type: "profile-changed";
  /** The profile before the change. */
  previous: Profile;
  /** The profile as saved. */
  profile: Profile;
  /** Set when one fact changed: null old = added, null new = removed. */
  fact?: { id: string; old: Fact | null; new: Fact | null };
};

export type ProfileListener = (event: ProfileChangedEvent) => void;
export type Unsubscribe = () => void;

/** Where the profile is kept: IndexedDB, or memory when IndexedDB is unavailable. */
export type ProfileStorage = {
  /** Whether data survives a reload (false for the in-memory fallback). */
  persistent: boolean;
  read(): Promise<unknown>;
  write(profile: Profile): Promise<void>;
  /** Deletes everything this storage holds. */
  destroy(): Promise<void>;
};

export type ProfileStore = {
  getProfile(): Promise<Profile>;
  /** Adds the fact, or replaces the one with the same id. */
  upsertFact(fact: Fact): Promise<Profile>;
  removeFact(id: string): Promise<Profile>;
  setProcedure(procedure: Profile["procedure"] | null): Promise<Profile>;
  setStepDone(stepId: string, done: boolean): Promise<Profile>;
  /** "Forget me": deletes the stored profile and starts empty. */
  forgetMe(): Promise<Profile>;
  subscribe(listener: ProfileListener): Unsubscribe;
  /** False when the profile only lives in memory for this session. */
  readonly persistent: boolean;
};

export const DB_NAME = "civich";
const DB_VERSION = 1;
const STORE = "profile";
const KEY = "current";

/** IndexedDB storage: one record holding the whole profile. */
export function indexedDbStorage(
  factory: IDBFactory = globalThis.indexedDB,
): ProfileStorage {
  let db: Promise<IDBDatabase> | undefined;

  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const request = factory.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => {
        // Another tab deleting the database ("Forget me") must not be blocked.
        request.result.onversionchange = () => {
          request.result.close();
          db = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    }));

  const run = async <T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const tx = (await open()).transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };

  return {
    persistent: true,
    read: () => run("readonly", (s) => s.get(KEY)),
    write: async (profile) => {
      await run("readwrite", (s) => s.put(profile, KEY));
    },
    destroy: async () => {
      const current = db;
      db = undefined;
      if (current) (await current).close();
      await new Promise<void>((resolve, reject) => {
        const request = factory.deleteDatabase(DB_NAME);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
    },
  };
}

/** Session-only storage for browsers without IndexedDB (e.g. some private modes). */
export function memoryStorage(): ProfileStorage {
  let saved: Profile | undefined;
  return {
    persistent: false,
    read: async () => (saved ? structuredClone(saved) : undefined),
    write: async (profile) => {
      saved = structuredClone(profile);
    },
    destroy: async () => {
      saved = undefined;
    },
  };
}

export function emptyProfile(now: Date): Profile {
  return { facts: [], progress: {}, updatedAt: now.toISOString() };
}

/**
 * A profile store over the given storage. Changes are applied one at a time in
 * call order, so concurrent edits never overwrite each other.
 */
export function createProfileStore(
  options: { storage?: ProfileStorage; now?: () => Date } = {},
): ProfileStore {
  const storage = options.storage ?? defaultStorage();
  const now = options.now ?? (() => new Date());
  const listeners = new Set<ProfileListener>();
  let loaded: Profile | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  /** Runs after every earlier operation, even ones that failed. */
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(operation, operation);
    queue = result.catch(() => undefined);
    return result;
  };

  const load = async (): Promise<Profile> => {
    if (loaded) return loaded;
    // A record that no longer matches the schema (an older app version, or
    // edited by hand) is dropped rather than trusted.
    const parsed = ProfileSchema.safeParse(await storage.read());
    loaded = parsed.success ? parsed.data : emptyProfile(now());
    return loaded;
  };

  const notify = (event: ProfileChangedEvent) => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        // One broken subscriber must not stop the others or the save.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };

  /** Saves `next` if it differs from the current profile, then notifies. */
  const change = (
    update: (current: Profile) => Profile | null,
    fact?: (current: Profile, next: Profile) => ProfileChangedEvent["fact"],
  ) =>
    enqueue(async () => {
      const previous = await load();
      const draft = update(previous);
      if (draft === null) return previous;
      const next = ProfileSchema.parse({
        ...draft,
        updatedAt: now().toISOString(),
      });
      await storage.write(next);
      loaded = next;
      notify({
        type: "profile-changed",
        previous,
        profile: next,
        ...(fact && { fact: fact(previous, next) }),
      });
      return next;
    });

  const findFact = (profile: Profile, id: string) =>
    profile.facts.find((f) => f.id === id) ?? null;

  return {
    persistent: storage.persistent,

    getProfile: () => enqueue(load),

    upsertFact: (input) => {
      const parsed = FactSchema.safeParse(input);
      if (!parsed.success) return Promise.reject(parsed.error);
      const fact = parsed.data;
      return change(
        (current) => {
          const old = findFact(current, fact.id);
          if (old && sameJson(old, fact)) return null;
          return {
            ...current,
            facts: old
              ? current.facts.map((f) => (f.id === fact.id ? fact : f))
              : [...current.facts, fact],
          };
        },
        (previous) => ({
          id: fact.id,
          old: findFact(previous, fact.id),
          new: fact,
        }),
      );
    },

    removeFact: (id) =>
      change(
        (current) =>
          findFact(current, id)
            ? { ...current, facts: current.facts.filter((f) => f.id !== id) }
            : null,
        (previous) => ({ id, old: findFact(previous, id), new: null }),
      ),

    setProcedure: (procedure) =>
      change((current) => {
        if (sameJson(current.procedure ?? null, procedure ?? null)) return null;
        const next: Profile = { ...current };
        if (procedure) next.procedure = procedure;
        else delete next.procedure;
        return next;
      }),

    setStepDone: (stepId, done) =>
      change((current) => {
        const progress = done ? "done" : "todo";
        if ((current.progress[stepId] ?? "todo") === progress) return null;
        return {
          ...current,
          progress: { ...current.progress, [stepId]: progress },
        };
      }),

    forgetMe: () =>
      enqueue(async () => {
        const previous = await load();
        await storage.destroy();
        loaded = emptyProfile(now());
        notify({ type: "profile-changed", previous, profile: loaded });
        return loaded;
      }),

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function defaultStorage(): ProfileStorage {
  return typeof globalThis.indexedDB === "undefined"
    ? memoryStorage()
    : indexedDbStorage();
}

// ---- The app's store (ARCHITECTURE.md section 4) ---------------------------

let appStore: ProfileStore | undefined;

/** The browser's profile store, created on first use. */
export function profileStore(): ProfileStore {
  appStore ??= createProfileStore();
  return appStore;
}

export const getProfile = () => profileStore().getProfile();
export const upsertFact = (fact: Fact) => profileStore().upsertFact(fact);
export const removeFact = (id: string) => profileStore().removeFact(id);
export const setProcedure = (procedure: Profile["procedure"] | null) =>
  profileStore().setProcedure(procedure);
export const setStepDone = (stepId: string, done: boolean) =>
  profileStore().setStepDone(stepId, done);
export const forgetMe = () => profileStore().forgetMe();
export const subscribe = (listener: ProfileListener) =>
  profileStore().subscribe(listener);
