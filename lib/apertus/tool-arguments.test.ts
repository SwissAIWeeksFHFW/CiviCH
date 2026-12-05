// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { readToolArguments } from "./tool-arguments";

const args = { factId: "move_date", value: "2027-03-01" };
const json = JSON.stringify(args);
const read = (raw: string) => readToolArguments(raw, "record_fact");

describe("readToolArguments", () => {
  it.each([
    ["plain JSON", json],
    ["native form", `<|tools_prefix|>[{"record_fact": ${json}}]`],
    [
      "native form after prose, with suffix",
      `I'll record that.<|tools_prefix|> [{"record_fact": ${json}}] <|tools_suffix|>`,
    ],
    ["fenced JSON", "```json\n" + JSON.stringify(args, null, 2) + "\n```"],
    ["fenced JSON after prose", "Here it is:\n```\n" + json + "\n```"],
    ["call syntax", 'record_fact(factId="move_date", value="2027-03-01")'],
  ])("reads %s", (_, raw) => {
    expect(read(raw)).toEqual(args);
  });

  it("reads nested JSON and Python literals in call syntax", () => {
    expect(
      readToolArguments(
        'classify_request(procedure="vd-moving", confidence=0.9, ' +
          'facts=[{"id": "has_dog", "value": true}, {"id": "x", "value": "a, b"}], ' +
          "clarify=None, sure=True)",
        "classify_request",
      ),
    ).toEqual({
      procedure: "vd-moving",
      confidence: 0.9,
      facts: [
        { id: "has_dog", value: true },
        { id: "x", value: "a, b" },
      ],
      clarify: null,
      sure: true,
    });
  });

  it("returns values as written, for Zod to check", () => {
    expect(read('record_fact(factId=1, value="x")')).toEqual({
      factId: 1,
      value: "x",
    });
  });

  it.each([
    ["prose", "Le 1er mars."],
    ["a JSON array", "[1, 2]"],
    ["broken JSON", '{"factId": "move_date", '],
    ["native form for another tool", `<|tools_prefix|>[{"other": ${json}}]`],
    [
      "native form with two calls",
      `<|tools_prefix|>[{"record_fact": ${json}}, {"record_fact": ${json}}]`,
    ],
    ["native form with no call", "<|tools_prefix|>[]"],
    [
      "native form with extra keys",
      `<|tools_prefix|>[{"record_fact": {}, "x": 1}]`,
    ],
    ["call syntax for another tool", 'other(factId="move_date")'],
    ["call syntax with text after", 'record_fact(factId="a") and more'],
    ["call syntax with a duplicate key", 'record_fact(a="1", a="2")'],
    ["call syntax with a bare word", "record_fact(factId=move_date)"],
    ["call syntax with single quotes", "record_fact(factId='move_date')"],
    ["call syntax, unbalanced", 'record_fact(facts=[{"id": "a"})'],
    ["call syntax, positional", 'record_fact("move_date")'],
  ])("refuses %s", (_, raw) => {
    expect(read(raw)).toBeUndefined();
  });

  it("reads a call with no arguments as an empty object", () => {
    expect(read("record_fact()")).toEqual({});
  });
});
