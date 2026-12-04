// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { EnvError, parseEnv, toPublicConfig } from "@/lib/env";

const secret = "sk-test-do-not-log-1234567890";
const cardKey = "c".repeat(64);

const live = {
  APERTUS_BASE_URL: "https://api.example.org/v1",
  APERTUS_API_KEY: secret,
  APERTUS_MODEL: "swiss-ai/Apertus-v1.5-70B",
  CIVICH_CARD_KEY: cardKey,
  CIVICH_PROVIDER_NAME: "Example host",
  CIVICH_PROVIDER_LOCATION: "Switzerland",
  CIVICH_PROVIDER_RETENTION: "No retention",
};

function errorOf(raw: Record<string, string | undefined>): EnvError {
  try {
    parseEnv(raw);
  } catch (e) {
    if (e instanceof EnvError) return e;
    throw e;
  }
  throw new Error("expected parseEnv to throw");
}

describe("parseEnv in live mode", () => {
  it("parses a complete environment", () => {
    const env = parseEnv(live);
    expect(env.mock).toBe(false);
    expect(env.apertus).toEqual({
      baseUrl: "https://api.example.org/v1",
      apiKey: secret,
      model: "swiss-ai/Apertus-v1.5-70B",
    });
    expect(env.cardKey).toBe(cardKey);
    expect(env.provider.locationVerified).toBe(false);
  });

  it("fails fast naming every missing required variable", () => {
    const err = errorOf({});
    for (const name of [
      "APERTUS_BASE_URL",
      "APERTUS_API_KEY",
      "APERTUS_MODEL",
      "CIVICH_CARD_KEY",
    ]) {
      expect(err.message).toContain(name);
    }
    expect(err.message).toContain("CIVICH_MOCK=1");
  });

  it("treats empty values from .env files as missing", () => {
    expect(errorOf({ ...live, APERTUS_API_KEY: "" }).message).toContain(
      "APERTUS_API_KEY",
    );
  });

  it("never puts secret values in the error message", () => {
    const err = errorOf({
      ...live,
      APERTUS_BASE_URL: `not a url ${secret}`,
      CIVICH_CARD_KEY: "short-secret",
    });
    expect(err.message).toContain("APERTUS_BASE_URL");
    expect(err.message).toContain("CIVICH_CARD_KEY");
    expect(err.message).not.toContain(secret);
    expect(err.message).not.toContain("short-secret");
  });

  it("rejects an unknown CIVICH_MOCK value", () => {
    expect(errorOf({ ...live, CIVICH_MOCK: "yes" }).message).toContain(
      "CIVICH_MOCK",
    );
  });
});

describe("parseEnv in mock mode", () => {
  it("needs no Apertus variables and generates a card key", () => {
    for (const CIVICH_MOCK of ["1", "true"]) {
      const env = parseEnv({ CIVICH_MOCK });
      expect(env.mock).toBe(true);
      expect(env.apertus.apiKey).toBeUndefined();
      expect(env.cardKey).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("keeps a configured card key", () => {
    expect(
      parseEnv({ CIVICH_MOCK: "1", CIVICH_CARD_KEY: cardKey }).cardKey,
    ).toBe(cardKey);
  });

  it("CIVICH_MOCK=0 means live mode", () => {
    expect(() => parseEnv({ CIVICH_MOCK: "0" })).toThrow(EnvError);
  });
});

describe("parseEnv CIVICH_RECORD", () => {
  it("is off by default and on in live development", () => {
    expect(parseEnv(live).record).toBe(false);
    expect(parseEnv({ CIVICH_MOCK: "1" }).record).toBe(false);
    expect(parseEnv({ ...live, CIVICH_RECORD: "1" }).record).toBe(true);
  });

  it("is refused together with mock mode", () => {
    expect(errorOf({ CIVICH_MOCK: "1", CIVICH_RECORD: "1" }).message).toMatch(
      /CIVICH_RECORD .*CIVICH_MOCK=1/,
    );
  });

  it("is refused in production", () => {
    expect(
      errorOf({ ...live, CIVICH_RECORD: "1", NODE_ENV: "production" }).message,
    ).toMatch(/CIVICH_RECORD is for development only/);
  });
});

describe("toPublicConfig", () => {
  it("exposes only mock mode and the provider name and location", () => {
    const pub = toPublicConfig(
      parseEnv({ ...live, CIVICH_PROVIDER_LOCATION_VERIFIED: "true" }),
    );
    expect(pub).toEqual({
      mock: false,
      provider: {
        name: "Example host",
        location: "Switzerland",
        locationVerified: true,
      },
    });
    const serialised = JSON.stringify(pub);
    for (const value of [secret, cardKey, "api.example.org", "Apertus-v1.5"]) {
      expect(serialised).not.toContain(value);
    }
  });
});
