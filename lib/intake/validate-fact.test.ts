// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import type { PackFact } from "@/lib/schemas";
import {
  invalidFacts,
  otherCanton,
  parseDateText,
  unusualDate,
  validateFact,
  vaudCommune,
  VAUD_COMMUNES,
} from "./validate-fact";

const TODAY = "2026-12-05";

const fact = (id: string, type: PackFact["type"]): PackFact => ({
  id,
  type,
  question: "?",
  why: "because",
});
const town = fact("to_municipality", "municipality");
const moveDate = fact("move_date", "date");

describe("vaudCommune", () => {
  it("returns the official name of a Vaud commune", () => {
    expect(vaudCommune("montreux")).toBe("Montreux");
    expect(vaudCommune("yverdon les bains")).toBe("Yverdon-les-Bains");
    expect(vaudCommune("Renens")).toBe("Renens (VD)");
    expect(VAUD_COMMUNES).toContain("Gland");
  });

  it("rejects places outside Vaud", () => {
    expect(vaudCommune("Fribourg")).toBeUndefined();
    expect(vaudCommune("Versoix")).toBeUndefined();
    expect(vaudCommune("")).toBeUndefined();
  });
});

describe("validateFact", () => {
  it("normalises a Vaud commune to its official name", () => {
    expect(validateFact(town, "  montreux ", TODAY)).toEqual({
      status: "ok",
      value: "Montreux",
    });
  });

  it("rejects a commune outside Vaud", () => {
    expect(validateFact(town, "fribourg", TODAY)).toEqual({
      status: "invalid",
      reason: "not_vaud_commune",
    });
  });

  it("rejects a value of the wrong type", () => {
    expect(validateFact(moveDate, "soon", TODAY)).toEqual({
      status: "invalid",
      reason: "bad_value",
    });
  });

  it("asks to confirm a date far in the past or future", () => {
    expect(validateFact(moveDate, "2003-05-20", TODAY)).toEqual({
      status: "confirm",
      value: "2003-05-20",
      reason: "date_past",
    });
    expect(validateFact(moveDate, "2029-01-01", TODAY)).toMatchObject({
      status: "confirm",
      reason: "date_future",
    });
    expect(validateFact(moveDate, "2027-03-01", TODAY)).toEqual({
      status: "ok",
      value: "2027-03-01",
    });
  });
});

describe("unusualDate", () => {
  it("allows up to 3 months back and 2 years ahead", () => {
    expect(unusualDate("2026-09-05", TODAY)).toBeNull();
    expect(unusualDate("2026-09-04", TODAY)).toBe("date_past");
    expect(unusualDate("2028-12-05", TODAY)).toBeNull();
    expect(unusualDate("2028-12-06", TODAY)).toBe("date_future");
  });
});

describe("invalidFacts", () => {
  it("lists facts whose value can't be used", () => {
    const facts = [
      {
        id: "to_municipality",
        value: "Fribourg",
        source: "user",
        confirmed: true,
      },
      { id: "move_date", value: "2003-05-20", source: "user", confirmed: true },
      { id: "unknown", value: "x", source: "user", confirmed: true },
      { id: "from_municipality", value: null, source: "user", confirmed: true },
    ] as const;
    const pack = [town, moveDate, fact("from_municipality", "municipality")];
    expect(invalidFacts(pack, [...facts], TODAY)).toEqual(["to_municipality"]);
  });
});

describe("parseDateText", () => {
  it.each([
    ["2027-03-01", "2027-03-01"],
    ["20 May", "2027-05-20"],
    ["on 20 May 2027", "2027-05-20"],
    ["1er mars", "2027-03-01"],
    ["March 1st", "2027-03-01"],
    ["1st of March", "2027-03-01"],
    ["1.3.2027", "2027-03-01"],
    ["15/12", "2026-12-15"],
    ["today", TODAY],
    ["tomorrow", "2026-12-06"],
    ["next month", "2027-01-01"],
    ["le mois prochain", "2027-01-01"],
  ])("reads %s", (text, expected) => {
    expect(parseDateText(text, TODAY)).toBe(expected);
  });

  it.each(["soon", "31 February 2027", "Lausanne", "32.1.2027", ""])(
    "gives null for %s",
    (text) => {
      expect(parseDateText(text, TODAY)).toBeNull();
    },
  );
});

describe("otherCanton", () => {
  it("finds a canton or town outside Vaud", () => {
    expect(otherCanton("Fribourg")).toBe("FR");
    expect(otherCanton("I'm moving from Geneva")).toBe("GE");
    expect(otherCanton("Zürich")).toBe("ZH");
    expect(otherCanton("Sion")).toBe("VS");
    expect(otherCanton("from NE")).toBe("NE");
  });

  it("leaves Vaud communes alone", () => {
    expect(otherCanton("Lausanne")).toBeNull();
    expect(otherCanton("Moiry")).toBeNull();
    expect(otherCanton("Bullet")).toBeNull();
    expect(otherCanton("not sure")).toBeNull();
  });
});
