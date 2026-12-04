// Co-authored-by: Claude Code <noreply@anthropic.com>
// Typed server environment (ARCHITECTURE.md section 7). Server only: this
// module reads the Apertus API key, so importing it from a client component
// fails the build. Never log the parsed values; error messages name the
// variables but never include what they contain.
import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";

/** Treat `KEY=` (empty) and whitespace-only values in .env files as unset. */
const blankToUndefined = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : v;

const optionalText = z.preprocess(
  blankToUndefined,
  z.string().trim().min(1).optional(),
);

const flag = z.preprocess(
  blankToUndefined,
  z
    .enum(["0", "1", "true", "false"], {
      error: 'must be "1", "0", "true" or "false"',
    })
    .optional()
    .transform((v) => v === "1" || v === "true"),
);

const RawEnvSchema = z
  .object({
    CIVICH_MOCK: flag,
    APERTUS_BASE_URL: z.preprocess(
      blankToUndefined,
      z
        .url({ protocol: /^https?$/, error: "must be an http(s) URL" })
        .optional(),
    ),
    APERTUS_API_KEY: optionalText,
    APERTUS_MODEL: optionalText,
    CIVICH_CARD_KEY: z.preprocess(
      blankToUndefined,
      z
        .string()
        .min(32, { error: "must be at least 32 characters" })
        .optional(),
    ),
    CIVICH_PROVIDER_NAME: optionalText,
    CIVICH_PROVIDER_LOCATION: optionalText,
    CIVICH_PROVIDER_RETENTION: optionalText,
    CIVICH_PROVIDER_LOCATION_VERIFIED: flag,
    CIVICH_RECORD: flag,
    NODE_ENV: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.CIVICH_RECORD && env.CIVICH_MOCK) {
      ctx.addIssue({
        code: "custom",
        path: ["CIVICH_RECORD"],
        message: "records live calls and cannot be used with CIVICH_MOCK=1",
      });
    }
    if (env.CIVICH_RECORD && env.NODE_ENV === "production") {
      ctx.addIssue({
        code: "custom",
        path: ["CIVICH_RECORD"],
        message: "is for development only and refused in production",
      });
    }
    if (env.CIVICH_MOCK) return;
    const required = [
      "APERTUS_BASE_URL",
      "APERTUS_API_KEY",
      "APERTUS_MODEL",
      "CIVICH_CARD_KEY",
    ] as const;
    for (const name of required) {
      if (env[name] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: "is required unless CIVICH_MOCK=1",
        });
      }
    }
  });

type ProviderConfig = {
  name: string | undefined;
  location: string | undefined;
  /** Only true when config says the location was verified; gates the 🇨🇭 badge. */
  locationVerified: boolean;
  retention: string | undefined;
};

export type ServerEnv =
  | {
      mock: false;
      apertus: { baseUrl: string; apiKey: string; model: string };
      /**
       * Dev only: write every answered Apertus request to fixtures/apertus/
       * for mock mode. Synthetic personas only; never real personal data.
       */
      record: boolean;
      cardKey: string;
      provider: ProviderConfig;
    }
  | {
      /** Recorded Apertus responses, no network and no key needed. */
      mock: true;
      record: false;
      apertus: {
        baseUrl: string | undefined;
        apiKey: string | undefined;
        model: string | undefined;
      };
      cardKey: string;
      provider: ProviderConfig;
    };

/** Thrown when the environment is invalid. The message never contains values. */
export class EnvError extends Error {
  constructor(problems: string[]) {
    super(
      `Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "See .env.example. Set CIVICH_MOCK=1 to run without Apertus.",
    );
    this.name = "EnvError";
  }
}

/** Parse an environment object. Pure apart from generating a mock card key. */
export function parseEnv(raw: Record<string, string | undefined>): ServerEnv {
  const result = RawEnvSchema.safeParse(raw);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map(
        (issue) => `${issue.path.join(".") || "env"} ${issue.message}`,
      ),
    );
  }
  const env = result.data;
  const provider: ProviderConfig = {
    name: env.CIVICH_PROVIDER_NAME,
    location: env.CIVICH_PROVIDER_LOCATION,
    locationVerified: env.CIVICH_PROVIDER_LOCATION_VERIFIED,
    retention: env.CIVICH_PROVIDER_RETENTION,
  };

  if (env.CIVICH_MOCK) {
    return {
      mock: true,
      record: false,
      apertus: {
        baseUrl: env.APERTUS_BASE_URL,
        apiKey: env.APERTUS_API_KEY,
        model: env.APERTUS_MODEL,
      },
      // Mock mode needs no secrets: an ephemeral key only invalidates cached
      // cards when the server restarts.
      cardKey: env.CIVICH_CARD_KEY ?? randomBytes(32).toString("hex"),
      provider,
    };
  }

  // superRefine guarantees these are set when not in mock mode.
  const { APERTUS_BASE_URL, APERTUS_API_KEY, APERTUS_MODEL, CIVICH_CARD_KEY } =
    env;
  if (
    !APERTUS_BASE_URL ||
    !APERTUS_API_KEY ||
    !APERTUS_MODEL ||
    !CIVICH_CARD_KEY
  ) {
    throw new EnvError(["required variables missing"]);
  }
  return {
    mock: false,
    record: env.CIVICH_RECORD,
    apertus: {
      baseUrl: APERTUS_BASE_URL,
      apiKey: APERTUS_API_KEY,
      model: APERTUS_MODEL,
    },
    cardKey: CIVICH_CARD_KEY,
    provider,
  };
}

let cached: ServerEnv | undefined;

/** The validated server environment, parsed once from process.env. */
export function getServerEnv(): ServerEnv {
  cached ??= parseEnv(process.env);
  return cached;
}

/**
 * The only configuration that may reach the browser: mock mode and the
 * provider's display name and location for the trust line and consent sheet.
 * Never the key, base URL or model.
 */
export type PublicConfig = {
  mock: boolean;
  provider: {
    name: string | undefined;
    location: string | undefined;
    locationVerified: boolean;
  };
};

export function toPublicConfig(env: ServerEnv): PublicConfig {
  return {
    mock: env.mock,
    provider: {
      name: env.provider.name,
      location: env.provider.location,
      locationVerified: env.provider.locationVerified,
    },
  };
}

export function getPublicConfig(): PublicConfig {
  return toPublicConfig(getServerEnv());
}
