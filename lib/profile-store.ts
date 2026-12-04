// Co-authored-by: Claude Code <noreply@anthropic.com>
// The user's profile (facts, procedure, step progress), kept only in the
// browser's IndexedDB (ARCHITECTURE.md section 10). This module never makes a
// network request: facts leave the device only in the bodies of the explicit
// /api/intake, /api/plan and /api/ask calls that components make themselves.
//
// Client only: on the server a module-level store would share one user's
// profile with every other user (non-negotiable 1), so a server import fails
// the build.
import "client-only";
import {
  type ConfirmedFact,
  ConfirmedFactSchema,
  type Fact,
  type Profile,
  ProfileSchema,
} from "@/lib/schemas";

/** Emitted after every saved change, in this tab and in the user's other tabs. */
export type ProfileChangedEvent = {
  type: "profile-changed";
  /** The profile before the change. */
  previous: Profile;
  /** The profile as saved. */
  profile: Profile;
  /** Set when one fact changed in this tab: null old = added, null new = removed. */
  fact?: { id: string; old: Fact | null; new: Fact | null };
  /** True when the change was made in another tab. */
  remote?: boolean;
};

export type ProfileListener = (event: ProfileChangedEvent) => void;
export type Unsubscribe = () => void;

/** The outcome of an atomic read-modify-write. */
export type StorageUpdate = { before: unknown; after: Profile | null };

/** Where the profile is kept: IndexedDB, or memory when IndexedDB is unavailable. */
export type ProfileStorage = {
  /** Whether data survives a reload (false for the in-memory fallback). */
  readonly persistent: boolean;
  read(): Promise<unknown>;
  /**
   * Reads the stored record, passes it to `change` and saves what it returns,
   * all in one transaction, so another tab's edit cannot slip in between.
   * `change` returning null saves nothing.
   */
  update(change: (stored: unknown) => Profile | null): Promise<StorageUpdate>;
  /** Deletes everything this storage holds. */
  destroy(): Promise<void>;
};

export type ProfileStore = {
  getProfile(): Promise<Profile>;
  /** Adds a confirmed fact, or replaces the one with the same id. */
  upsertFact(fact: ConfirmedFact): Promise<Profile>;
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
export const CHANNEL_NAME = "civich-profile";
const DB_VERSION = 1;
const STORE = "profile";
const KEY = "current";

/** Thrown by forgetMe when another open tab keeps the database from being deleted. */
export class ForgetMeBlockedError extends Error {
  constructor() {
    super(
      "Your data could not be deleted because CiviCH is open in another tab. Close the other tabs and try again.",
    );
    this.name = "ForgetMeBlockedError";
  }
}

/** IndexedDB storage: one record holding the whole profile. */
export function indexedDbStorage(
  factory: IDBFactory = globalThis.indexedDB,
  options: { blockedTimeoutMs?: number } = {},
): ProfileStorage {
  const blockedTimeoutMs = options.blockedTimeoutMs ?? 3000;
  let db: Promise<IDBDatabase> | undefined;

  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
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
    }).catch((error: unknown) => {
      db = undefined;
      throw error;
    }));

  const transaction = async <T>(
    mode: IDBTransactionMode,
    body: (store: IDBObjectStore, done: (value: T) => void) => void,
  ): Promise<T> => {
    const tx = (await open()).transaction(STORE, mode);
    let result: T;
    body(tx.objectStore(STORE), (value) => {
      result = value;
    });
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };

  return {
    persistent: true,
    read: () =>
      transaction<unknown>("readonly", (store, done) => {
        const get = store.get(KEY);
        get.onsuccess = () => done(get.result);
      }),
    update: (change) =>
      transaction<StorageUpdate>("readwrite", (store, done) => {
        const get = store.get(KEY);
        get.onsuccess = () => {
          const after = change(get.result);
          if (after !== null) store.put(after, KEY);
          done({ before: get.result, after });
        };
      }),
    destroy: async () => {
      const current = db;
      db = undefined;
      if (current) (await current.catch(() => undefined))?.close();
      await new Promise<void>((resolve, reject) => {
        const request = factory.deleteDatabase(DB_NAME);
        let timer: ReturnType<typeof setTimeout> | undefined;
        request.onsuccess = () => {
          clearTimeout(timer);
          resolve();
        };
        request.onerror = () => {
          clearTimeout(timer);
          reject(request.error);
        };
        // A tab that does not close its connection holds the delete. Give it
        // a moment, then tell the user instead of hanging.
        request.onblocked = () => {
          timer ??= setTimeout(
            () => reject(new ForgetMeBlockedError()),
            blockedTimeoutMs,
          );
        };
      });
    },
  };
}

/** Session-only storage for browsers without IndexedDB (e.g. some private modes). */
export function memoryStorage(): ProfileStorage {
  let saved: unknown;
  return {
    persistent: false,
    read: async () => structuredClone(saved),
    update: async (change) => {
      const before = structuredClone(saved);
      const after = change(structuredClone(saved));
      if (after !== null) saved = structuredClone(after);
      return { before, after };
    },
    destroy: async () => {
      saved = undefined;
    },
  };
}

/**
 * Uses `primary` until a read or write fails (IndexedDB exists but cannot be
 * opened, as in some locked-down modes), then keeps the profile in memory for
 * the session and reports `persistent: false`.
 */
export function withMemoryFallback(primary: ProfileStorage): ProfileStorage {
  let active = primary;
  const fallBack = () => {
    active = memoryStorage();
    return active;
  };
  return {
    get persistent() {
      return active.persistent;
    },
    read: async () => {
      if (active !== primary) return active.read();
      return primary.read().catch(() => fallBack().read());
    },
    update: async (change) => {
      if (active !== primary) return active.update(change);
      return primary.update(change).catch(() => fallBack().update(change));
    },
    // Deleting must not silently "succeed" in memory while IndexedDB keeps
    // the data, so a blocked delete reaches the caller.
    destroy: async () => {
      if (active !== primary) await active.destroy();
      await primary.destroy();
    },
  };
}

export function emptyProfile(now: Date): Profile {
  return { facts: [], progress: {}, updatedAt: now.toISOString() };
}

type Channel = Pick<
  BroadcastChannel,
  "postMessage" | "addEventListener" | "close"
> & { unref?: () => void };

/**
 * A profile store over the given storage. Every operation reads the stored
 * profile afresh (no cache), so edits and "Forget me" from other tabs are never
 * undone. Operations in this tab run one at a time in call order.
 */
export function createProfileStore(
  options: {
    storage?: ProfileStorage;
    now?: () => Date;
    /** Tells the user's other tabs about changes; null turns it off. */
    channelName?: string | null;
  } = {},
): ProfileStore {
  const storage = options.storage ?? defaultStorage();
  const now = options.now ?? (() => new Date());
  const listeners = new Set<ProfileListener>();
  let queue: Promise<unknown> = Promise.resolve();
  /** Last profile this tab saw; only for `previous` in remote events, never written back. */
  let lastSeen: Profile | undefined;

  /** Runs after every earlier operation, even ones that failed. */
  const enqueue = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(operation, operation);
    queue = result.catch(() => undefined);
    return result;
  };

  /**
   * A record that no longer matches the schema (an older app version, or
   * edited by hand) is dropped rather than trusted.
   */
  const parse = (stored: unknown): Profile => {
    const parsed = ProfileSchema.safeParse(stored);
    return parsed.success ? parsed.data : emptyProfile(now());
  };

  const notify = (event: ProfileChangedEvent) => {
    for (const listener of listeners) {
      try {
        // Each listener gets its own copy, so none can change what others see.
        listener(structuredClone(event));
      } catch (error) {
        // One broken subscriber must not stop the others or the save.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };

  const channel = openChannel(
    options.channelName === undefined ? CHANNEL_NAME : options.channelName,
  );
  channel?.addEventListener("message", () => {
    enqueue(async () => {
      const profile = parse(await storage.read());
      const previous = lastSeen ?? emptyProfile(now());
      lastSeen = profile;
      notify({ type: "profile-changed", previous, profile, remote: true });
    }).catch(() => undefined);
  });

  const announce = (event: ProfileChangedEvent) => {
    lastSeen = event.profile;
    notify(event);
    channel?.postMessage("changed");
  };

  /** Applies `update` to the stored profile atomically, then notifies. */
  const change = (
    update: (current: Profile) => Profile | null,
    fact?: (previous: Profile) => ProfileChangedEvent["fact"],
  ) =>
    enqueue(async () => {
      const result = await storage.update((stored) => {
        const draft = update(parse(stored));
        return draft === null
          ? null
          : ProfileSchema.parse({ ...draft, updatedAt: now().toISOString() });
      });
      const previous = parse(result.before);
      if (result.after === null) {
        lastSeen = previous;
        return structuredClone(previous);
      }
      announce({
        type: "profile-changed",
        previous,
        profile: result.after,
        ...(fact && { fact: fact(previous) }),
      });
      return structuredClone(result.after);
    });

  const findFact = (profile: Profile, id: string) =>
    profile.facts.find((f) => f.id === id) ?? null;

  return {
    get persistent() {
      return storage.persistent;
    },

    getProfile: () =>
      enqueue(async () => {
        lastSeen = parse(await storage.read());
        return structuredClone(lastSeen);
      }),

    upsertFact: (input) => {
      // Proposals (confirmed: false) stay in the component that shows them;
      // only facts the user confirmed are kept (non-negotiable 3).
      const parsed = ConfirmedFactSchema.safeParse(input);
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
        const previous = parse(await storage.read().catch(() => undefined));
        await storage.destroy();
        const profile = emptyProfile(now());
        announce({ type: "profile-changed", previous, profile });
        return structuredClone(profile);
      }),

    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function openChannel(name: string | null): Channel | undefined {
  if (name === null || typeof globalThis.BroadcastChannel === "undefined") {
    return undefined;
  }
  const channel: Channel = new BroadcastChannel(name);
  // Node keeps the process alive while a channel is open; browsers have no unref.
  channel.unref?.();
  return channel;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function defaultStorage(): ProfileStorage {
  return typeof globalThis.indexedDB === "undefined"
    ? memoryStorage()
    : withMemoryFallback(indexedDbStorage());
}

// ---- The app's store (ARCHITECTURE.md section 4) ---------------------------

let appStore: ProfileStore | undefined;

/** The browser's profile store, created on first use. */
export function profileStore(): ProfileStore {
  appStore ??= createProfileStore();
  return appStore;
}

export const getProfile = () => profileStore().getProfile();
export const upsertFact = (fact: ConfirmedFact) =>
  profileStore().upsertFact(fact);
export const removeFact = (id: string) => profileStore().removeFact(id);
export const setProcedure = (procedure: Profile["procedure"] | null) =>
  profileStore().setProcedure(procedure);
export const setStepDone = (stepId: string, done: boolean) =>
  profileStore().setStepDone(stepId, done);
export const forgetMe = () => profileStore().forgetMe();
export const subscribe = (listener: ProfileListener) =>
  profileStore().subscribe(listener);
