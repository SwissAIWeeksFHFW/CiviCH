// Co-authored-by: Claude Code <noreply@anthropic.com>
// Read a tool call's arguments out of the text the endpoint returns (#159).
//
// The OpenAI-compatible API should give the arguments as a JSON object. Since
// 2026-12-05 the hosted endpoint no longer parses Apertus' tool calls, and the
// same call comes back in one of several wrappers, in `arguments` or in the
// message `content`:
//
//   {"factId": "move_date", "value": "2027-03-01"}             plain JSON
//   <|tools_prefix|>[{"record_fact": {...}}]<|tools_suffix|>   Apertus native
//   ```json\n{...}\n```                                         fenced JSON
//   record_fact(factId="move_date", value="2027-03-01")        call syntax
//
// Each reader only unwraps; values are returned as written, never fixed up,
// and the tool's Zod schema checks them afterwards. Text that matches none of
// the forms exactly gives undefined, and callTool sends the repair retry.

/** The arguments the text holds for tool `name`, or undefined. */
export function readToolArguments(raw: string, name: string): unknown {
  for (const read of [readJson, readNative, readFenced, readCallSyntax]) {
    const value = read(raw.trim(), name);
    if (value !== undefined) return value;
  }
  return undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A JSON object, as the API is meant to send it. */
function readJson(raw: string): unknown {
  const value = parseJson(raw);
  return isRecord(value) ? value : undefined;
}

const NATIVE_PREFIX = "<|tools_prefix|>";
const NATIVE_SUFFIX = "<|tools_suffix|>";

/**
 * Apertus' native form: optional prose, `<|tools_prefix|>`, a JSON array with
 * exactly one `{ "<name>": <arguments> }`, optional `<|tools_suffix|>`.
 */
function readNative(raw: string, name: string): unknown {
  const start = raw.indexOf(NATIVE_PREFIX);
  if (start === -1) return undefined;
  let body = raw.slice(start + NATIVE_PREFIX.length).trim();
  if (body.endsWith(NATIVE_SUFFIX)) {
    body = body.slice(0, -NATIVE_SUFFIX.length).trim();
  }
  const calls = parseJson(body);
  if (!Array.isArray(calls) || calls.length !== 1) return undefined;
  const [call] = calls as unknown[];
  if (!isRecord(call)) return undefined;
  const keys = Object.keys(call);
  return keys.length === 1 && keys[0] === name ? call[name] : undefined;
}

const FENCE = /^(?:[^`]*?)```(?:json)?[ \t]*\n([\s\S]*?)\n?```\s*$/;

/** One JSON object in a Markdown code fence, optionally after prose. */
function readFenced(raw: string): unknown {
  const body = FENCE.exec(raw)?.[1];
  return body === undefined ? undefined : readJson(body.trim());
}

const PYTHON_LITERALS: Record<string, unknown> = {
  True: true,
  False: false,
  None: null,
};

/**
 * `name(key=value, ...)` where every value is JSON (or True, False, None).
 * The whole text must be the one call; duplicate keys are refused.
 */
function readCallSyntax(raw: string, name: string): unknown {
  if (!raw.startsWith(`${name}(`) || !raw.endsWith(")")) return undefined;
  const inner = raw.slice(name.length + 1, -1).trim();
  const args: Record<string, unknown> = {};
  if (inner === "") return args;
  const parts = splitTopLevel(inner);
  if (!parts) return undefined;
  for (const part of parts) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(
      part.trim(),
    );
    if (!match) return undefined;
    const [, key, text] = match as unknown as [string, string, string];
    if (Object.hasOwn(args, key)) return undefined;
    const literal = text.trim();
    const value = Object.hasOwn(PYTHON_LITERALS, literal)
      ? PYTHON_LITERALS[literal]
      : parseJson(literal);
    if (value === undefined) return undefined;
    args[key] = value;
  }
  return args;
}

/** Split on commas outside strings and brackets; null if unbalanced. */
function splitTopLevel(text: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"') quote = c;
    else if (c === "[" || c === "{" || c === "(") depth++;
    else if (c === "]" || c === "}" || c === ")") {
      if (--depth < 0) return null;
    } else if (c === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (quote || depth !== 0) return null;
  parts.push(text.slice(start));
  return parts;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
