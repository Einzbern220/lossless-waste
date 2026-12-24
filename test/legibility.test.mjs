import test from "node:test";
import assert from "node:assert/strict";
import { legibility } from "../src/core/legibility.mjs";
import { revSource, restoreRevision } from "../src/rev.mjs";

const SRC = `// A module
import { readFile } from "node:fs";
export default function summarize(entries, limit) {
  // count and slice
  const selected = entries.slice(0, limit);
  const count = selected.length;
  return { count, selected };
}
`;

test("legibility drops after rev", () => {
  const before = legibility(SRC, "a.js");
  const res = revSource(SRC, "a.js");
  const after = legibility(res.text, "a.js");
  assert.ok(before.score > after.score, `${before.score} !> ${after.score}`);
  assert.ok(after.score < 50);
});

test("identical input yields identical score", () => {
  const a = legibility(SRC, "a.js");
  const b = legibility(SRC, "a.js");
  assert.deepEqual(a, b);
});

test("typescript values are renamed, type names survive, restore is exact", () => {
  const src = `type Box<T> = { value: T };
export default function wrap<T>(value: T): Box<T> {
  const inner: Box<T> = { value };
  return inner;
}
`;
  const res = revSource(src, "a.ts");
  assert.ok(res.text.includes("type Box<T>"));
  assert.ok(res.text.includes(": Box<T>"));
  assert.ok(res.text.includes("sub_"));
  assert.ok(res.text.includes("arg_"));
  assert.equal(restoreRevision(res.text, res.witness), src);
});
