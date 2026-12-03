import assert from "node:assert/strict";
import { test } from "node:test";
import { redactText } from "../src/redact.js";
import { createParser, formatDriftWarning } from "../src/sessions/parse.js";

/** Deterministic PRNG (Mulberry32) so fuzz tests are reproducible. */
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: () => number, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;

test("fuzz: parser never throws on malformed or mutated JSONL lines", () => {
  const rng = makeRng(0x5a1d);
  const parser = createParser("/tmp/fuzz-repo");
  const fragments = [
    "{",
    "}",
    "null",
    "[]",
    "12345",
    '"just a string"',
    '{"type":"user"}',
    '{"type":"user","cwd":null,"message":123}',
    '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":42}}]}}',
    '{"type":"user","cwd":"/tmp/fuzz-repo","timestamp":"not-a-date","message":{"content":"hello"}}',
    '{"type":"user","cwd":"/tmp/fuzz-repo","timestamp":"2026-10-04T10:00:00Z","message":{"content":[{"type":"text","text":"hi </script>"}]}}',
    '{"type":"progress","data":{"nested":[1,2,3]}}',
    "\u0000\u0007\ufffd",
  ];

  let nonEmpty = 0;
  for (let i = 0; i < 300; i++) {
    const base = pick(rng, fragments);
    const cut = rng() < 0.4 ? base.slice(0, Math.floor(rng() * base.length)) : base;
    if (cut.trim().length > 0) nonEmpty++;
    parser.line(cut);
  }

  const result = parser.finish();
  assert.equal(result.diagnostics.lines, nonEmpty);
  assert.ok(result.diagnostics.malformed > 0);
});

test("fuzz: redaction never throws, masks injected secrets, and is idempotent", () => {
  const rng = makeRng(0xbeef);
  const tokens = [
    "sk-abcdefghijklmnopqrstuvwxyz123456",
    "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    "user.name@example.org",
    "/Users/alice/projects/app",
    "C:\\Users\\alice\\projects\\app",
    "192.168.10.42",
    "plain prose with words",
    "</script><script>alert(1)</script>",
    "\n\t  ",
  ];

  for (let i = 0; i < 250; i++) {
    const parts: string[] = [];
    const count = 1 + Math.floor(rng() * 6);
    for (let j = 0; j < count; j++) parts.push(pick(rng, tokens));
    const input = parts.join(rng() < 0.5 ? " " : "\n");

    const once = redactText(input);
    const twice = redactText(once.text);
    assert.equal(twice.text, once.text);
    assert.ok(!once.text.includes("sk-abcdefghijklmnopqrstuvwxyz123456"));
    assert.ok(!once.text.includes("ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890"));
    assert.ok(!once.text.includes("user.name@example.org"));
    assert.ok(!once.text.includes("/Users/alice"));
    assert.ok(!once.text.includes("C:\\Users\\alice"));
    assert.ok(!once.text.includes("192.168.10.42"));
  }
});

test("parse: formatDriftWarning flags high malformed rate or zero prompts on non-trivial files", () => {
  const base = {
    files: 1,
    lines: 20,
    malformed: 0,
    ignoredByType: {},
    sidechain: 0,
    outOfRepo: 0,
    meta: 0,
    toolResults: 0,
    wrappers: 0,
    empty: 0,
    duplicatePrompts: 0,
    touchesOutsideRepo: 0,
    touchesWithoutPrompt: 0,
  };

  assert.equal(formatDriftWarning(base, 5), null);
  assert.match(formatDriftWarning({ ...base, malformed: 6 }, 2) ?? "", /malformed/);
  assert.match(formatDriftWarning(base, 0) ?? "", /found 0 prompts/);
  assert.equal(formatDriftWarning({ ...base, outOfRepo: 15 }, 0), null);
});
