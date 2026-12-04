// Co-authored-by: Claude Code <noreply@anthropic.com>
import { describe, expect, it } from "vitest";
import { CanonicalJsonError, canonicalJson, sha256 } from "./canonical";

describe("canonicalJson", () => {
  it("sorts object keys and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson({ a: { d: 1, c: 2 }, b: [] })).toBe(
      '{"a":{"c":2,"d":1},"b":[]}',
    );
  });

  it("does not reorder arrays", () => {
    expect(canonicalJson([3, 1, 2])).toBe("[3,1,2]");
  });

  it("sorts keys by UTF-16 code unit, not locale", () => {
    expect(canonicalJson({ a: 1, B: 2, ä: 3, A: 4 })).toBe(
      '{"A":4,"B":2,"a":1,"ä":3}',
    );
  });

  it("writes numbers in shortest round-trip form", () => {
    expect(canonicalJson({ n: 1.0 })).toBe('{"n":1}');
    expect(canonicalJson({ n: -0 })).toBe('{"n":0}');
    expect(canonicalJson({ n: 1e21 })).toBe('{"n":1e+21}');
  });

  it("drops undefined properties, like JSON.stringify", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
    expect(canonicalJson([1, undefined, 2])).toBe("[1,null,2]");
  });

  it("is stable whatever order the same object was built in", () => {
    const one: Record<string, unknown> = {};
    one["z"] = { y: 1, x: [true, null] };
    one["a"] = "text";
    const two: Record<string, unknown> = {};
    two["a"] = "text";
    two["z"] = { x: [true, null], y: 1 };

    expect(canonicalJson(two)).toBe(canonicalJson(one));
  });

  it("throws on values JSON cannot represent", () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ n: Infinity })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson(10n)).toThrow(CanonicalJsonError);
  });

  it("names the path of the offending value", () => {
    expect(() => canonicalJson({ a: [{ b: Number.NaN }] })).toThrow(/a\.0\.b/);
  });

  it("sorts keys inside objects nested in arrays, keeping array order", () => {
    expect(
      canonicalJson([[{ b: 1, a: [2, 1] }], [], [[{ d: undefined, c: null }]]]),
    ).toBe('[[{"a":[2,1],"b":1}],[],[[{"c":null}]]]');
  });

  it("writes array holes as null, like JSON.stringify", () => {
    const sparse = [1, , 2];
    expect(canonicalJson(sparse)).toBe("[1,null,2]");
    expect(canonicalJson(sparse)).toBe(JSON.stringify(sparse));
    expect(canonicalJson(new Array(2))).toBe("[null,null]");
  });

  it("accepts objects without a prototype", () => {
    const bare = Object.create(null) as Record<string, unknown>;
    bare["b"] = 1;
    bare["a"] = 2;
    expect(canonicalJson(bare)).toBe('{"a":2,"b":1}');
  });

  it("throws on a top-level undefined instead of returning a non-string", () => {
    expect(() => canonicalJson(undefined)).toThrow(CanonicalJsonError);
  });

  it("throws on non-plain objects instead of hashing them as {}", () => {
    for (const value of [
      new Date("2027-03-01T00:00:00Z"),
      new Map([["a", 1]]),
      new Set([1]),
      Buffer.from("abc"),
      new Uint8Array([1, 2]),
      /re/,
      new (class Point {
        x = 1;
      })(),
    ]) {
      expect(() => canonicalJson({ v: value })).toThrow(/v: /);
    }
  });

  it("throws on cycles instead of overflowing the stack", () => {
    const loop: Record<string, unknown> = { a: 1 };
    loop["self"] = { back: loop };
    expect(() => canonicalJson(loop)).toThrow(/self\.back: .*cycle/);

    const list: unknown[] = [];
    list.push(list);
    expect(() => canonicalJson(list)).toThrow(CanonicalJsonError);
  });

  it("serialises the same object twice when it is shared, not cyclic", () => {
    const shared = { z: 1, y: [2] };
    expect(canonicalJson({ a: shared, b: [shared] })).toBe(
      '{"a":{"y":[2],"z":1},"b":[{"y":[2],"z":1}]}',
    );
  });
});

describe("sha256", () => {
  it("hashes strings as UTF-8", () => {
    expect(sha256("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hashes bytes identically to their UTF-8 string", () => {
    expect(sha256(Buffer.from("héllo", "utf8"))).toBe(sha256("héllo"));
  });
});
