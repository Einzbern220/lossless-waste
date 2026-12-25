import test from "node:test";
import assert from "node:assert/strict";
import { revSource, restoreRevision } from "../src/rev.mjs";
import { applyEdits, restoreFromEdits } from "../src/core/edits.mjs";

const SOURCE = `// top comment
import { createHash } from "node:crypto";

/**
 * Named export: its name is API, so it must survive.
 */
export function verifyPassword(password, salt, digest) {
  // body comment
  const material = \`\${salt}:\${password}\`;
  return createHash("sha256").update(material).digest("hex") === digest;
}

export default function login(user, password, db) {
  const { passwordHash, salt } = db.get(user);
  const record = { user, ok: true, salt };
  const ok = verifyPassword(password, salt, passwordHash);
  return ok ? record : { ...record, ok: false };
}
`;

test("edits round-trip including zero-length deletions", () => {
  const input = "hello /* x */ world";
  const out = applyEdits(input, [
    { inStart: 6, inEnd: 13, outText: " ", why: "comment" },
    { inStart: 0, inEnd: 5, outText: "hello!", why: "rename" },
  ]);
  assert.equal(out.text, "hello!   world");
  assert.equal(restoreFromEdits(out.text, out.edits), input);
});

test("rev is byte-exact reversible", () => {
  const res = revSource(SOURCE, "login.js");
  assert.equal(restoreRevision(res.text, res.witness), SOURCE);
});

test("comments are gone, names are mangled, named export survives", () => {
  const res = revSource(SOURCE, "login.js");
  assert.ok(!res.text.includes("top comment"));
  assert.ok(!res.text.includes("body comment"));
  assert.ok(res.text.includes("export function verifyPassword"));
  assert.ok(res.text.includes("sub_"));
  assert.ok(res.text.includes("arg_"));
  assert.ok(res.text.includes("v1"));
  assert.ok(res.text.includes('import { createHash as '));
  assert.ok(res.text.includes("passwordHash:"), "shorthand key must be kept");
});

test("transformed module still behaves the same", async () => {
  const res = revSource(SOURCE, "login.js");
  const a = await import(`data:text/javascript,${encodeURIComponent(SOURCE)}`);
  const b = await import(`data:text/javascript,${encodeURIComponent(res.text)}`);
  const db = {
    get() {
      return {
        salt: "pepper",
        passwordHash: a.verifyPassword("hunter2", "pepper", "x"),
      };
    },
  };
  const digest = (await import("node:crypto"))
    .createHash("sha256")
    .update("pepper:hunter2")
    .digest("hex");
  db.get = () => ({ salt: "pepper", passwordHash: digest });
  assert.deepEqual(b.default("alice", "hunter2", db), a.default("alice", "hunter2", db));
  assert.deepEqual(
    b.default("alice", "wrong", db),
    a.default("alice", "wrong", db)
  );
  assert.equal(
    b.verifyPassword("hunter2", "pepper", digest),
    a.verifyPassword("hunter2", "pepper", digest)
  );
});

test("witness notes explain skipped renames", () => {
  const res = revSource(SOURCE, "login.js");
  assert.ok(res.witness.notes.some((n) => n.includes("named export")));
});

test("script top-level names are not renamed", () => {
  const src = "function topLevel(x) { return x + 1; }\nconst y = topLevel(2);\n";
  const res = revSource(src, "legacy.js");
  assert.ok(res.text.includes("function topLevel"));
  assert.equal(restoreRevision(res.text, res.witness), src);
});

test("multiline block comment preserves ASI semantics and restores byte-exact", async () => {
  const src = `export default function check() {
  return /*
  multiline comment triggers ASI
  */ 42;
}
`;
  const res = revSource(src, "asi.mjs");
  assert.equal(restoreRevision(res.text, res.witness), src);
  const a = await import(`data:text/javascript,${encodeURIComponent(src)}`);
  const b = await import(`data:text/javascript,${encodeURIComponent(res.text)}`);
  assert.equal(a.default(), undefined);
  assert.equal(b.default(), undefined);
});

test("TS class and value referenced in type annotations are skipped safely", () => {
  const src = `class Account {
  id: number = 1;
}
const defaults = { retries: 3 };
type RetryConfig = typeof defaults;
export default function inspect(acc: Account, cfg: RetryConfig) {
  return acc.id + cfg.retries;
}
`;
  const res = revSource(src, "account.ts");
  assert.ok(res.text.includes("class Account"), "class referenced as TS type must survive");
  assert.ok(res.text.includes("const defaults ="), "value referenced by typeof must survive");
  assert.ok(res.text.includes("arg_1: Account"), "parameter annotation must survive");
  assert.ok(res.text.includes("arg_2: RetryConfig"), "parameter annotation must survive");
  assert.ok(res.witness.notes.some((n) => n.includes("referenced in TS type")));
  assert.equal(restoreRevision(res.text, res.witness), src);
});

test("TS annotations survive renaming of params and typed variables", () => {
  const src = `type Box<T> = { value: T };
export default function wrap<T>(value: T, extra?: T): Box<T> {
  const inner: Box<T> = { value, extra };
  return inner;
}
`;
  const res = revSource(src, "box.ts");
  assert.ok(res.text.includes("arg_1: T"));
  assert.ok(res.text.includes("arg_2?: T"));
  assert.ok(res.text.includes("const v1: Box<T>"));
  assert.ok(res.text.includes("): Box<T>"));
  assert.ok(res.text.includes("{ value: arg_1, extra: arg_2 }"));
  assert.equal(restoreRevision(res.text, res.witness), src);
});

test("restoreFromEdits rejects same-length tampering inside an edit span", () => {
  const src = `export default function f(alpha) { return alpha + 1; }\n`;
  const res = revSource(src, "tamper.mjs");
  assert.ok(res.text.includes("arg_1"));
  const tampered = res.text.replaceAll("arg_1", "arg_9");
  assert.throws(() => restoreRevision(tampered, res.witness), /tampered|mismatch/i);
});

