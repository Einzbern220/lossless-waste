import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "..", "bin", "waste.mjs");

function run(cwd, ...args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
}

function tempProject() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "waste-"));
}

test("rev -> verify -> restore end to end", () => {
  const dir = tempProject();
  fs.mkdirSync(path.join(dir, "src"));
  const src = fs.readFileSync(
    path.join(here, "..", "examples", "src", "login.js"),
    "utf8"
  );
  fs.writeFileSync(path.join(dir, "src", "login.js"), src);

  let r = run(dir, "rev", "src/login.js");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /legibility/);
  const degraded = fs.readFileSync(
    path.join(dir, ".waste", "src", "login.js"),
    "utf8"
  );
  assert.notEqual(degraded, src);
  assert.ok(degraded.includes("sub_"));

  r = run(dir, "verify");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\/1 receipts verified/);

  r = run(dir, "restore", ".waste/src/login.js");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    fs.readFileSync(path.join(dir, ".waste", "restored", "src", "login.js"), "utf8"),
    src
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a re-run supersedes the old receipt into receipts/archive", () => {
  const dir = tempProject();
  fs.writeFileSync(path.join(dir, "a.mjs"), "export default function twice(x) {\n  return x * 2;\n}\n");
  let r = run(dir, "rev", "a.mjs");
  assert.equal(r.status, 0, r.stderr);
  fs.writeFileSync(path.join(dir, "a.mjs"), "export default function twice(x) {\n  // changed\n  return x * 3;\n}\n");
  r = run(dir, "rev", "a.mjs");
  assert.equal(r.status, 0, r.stderr);
  r = run(dir, "verify");
  assert.equal(r.status, 0, r.stderr);
  const receiptsDir = path.join(dir, ".waste", "receipts");
  const archived = fs.readdirSync(path.join(receiptsDir, "archive"));
  assert.equal(archived.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("restore and verify refuse a tampered degraded file", () => {
  const dir = tempProject();
  fs.writeFileSync(path.join(dir, "a.mjs"), "export default function f(x) { return x; }\n");
  let r = run(dir, "rev", "a.mjs");
  assert.equal(r.status, 0, r.stderr);
  const degradedPath = path.join(dir, ".waste", "a.mjs");
  const originalDegraded = fs.readFileSync(degradedPath, "utf8");
  // Same-length tamper inside an edit span
  fs.writeFileSync(degradedPath, originalDegraded.replace("arg_1", "arg_9"));

  r = run(dir, "restore", ".waste/a.mjs");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not match witness/i);

  r = run(dir, "verify");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /FAIL/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("CLI rejects missing option values and out-of-range quality", () => {
  const dir = tempProject();
  let r = run(dir, "rev", "a.mjs", "-o");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /missing value/i);

  r = run(dir, "rot", "a.jpg", "--quality", "0");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /1 and 100/);
  fs.rmSync(dir, { recursive: true, force: true });
});

