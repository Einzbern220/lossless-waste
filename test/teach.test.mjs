import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { revSource, restoreRevision } from "../src/rev.mjs";
import {
  groupRevealSteps,
  revealRevision,
  analyzeStudentSubmission,
} from "../src/teach.mjs";
import { generateClassroomHtml } from "../src/teach-page.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "..", "bin", "waste.mjs");
const loginSample = fs.readFileSync(
  path.join(here, "..", "examples", "src", "login.js"),
  "utf8"
);

function run(cwd, ...args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
}

test("revealRevision supports category, step, and symbol partial restoration", () => {
  const res = revSource(loginSample, "login.js");
  const steps = groupRevealSteps(res.witness);
  assert.ok(steps.length >= 4);

  // Only comments restored -> comments back, identifiers still mangled
  const commentsOnly = revealRevision(res.text, res.witness, { only: "comments" });
  assert.ok(commentsOnly.text.includes("Never store plaintext passwords"));
  assert.ok(commentsOnly.text.includes("arg_1"));
  assert.ok(commentsOnly.text.includes("sub_"));

  // Only functions restored -> default function login is back, params still mangled
  const fnOnly = revealRevision(res.text, res.witness, { only: "functions" });
  assert.ok(fnOnly.text.includes("export default function login("));
  assert.ok(fnOnly.text.includes("arg_4"));

  // Step 0 reveals nothing; step = steps.length equals exact original source
  const step0 = revealRevision(res.text, res.witness, { step: 0 });
  assert.equal(step0.text, res.text);
  const stepAll = revealRevision(res.text, res.witness, { step: steps.length });
  assert.equal(stepAll.text, loginSample);

  // Reveal single symbol
  const fnStep = steps.find((s) => s.kind === "function");
  const symRes = revealRevision(res.text, res.witness, { symbols: [fnStep.mangled] });
  assert.ok(symRes.text.includes("function login("));
  assert.ok(!symRes.text.includes(fnStep.mangled));
});

test("analyzeStudentSubmission evaluates legibility, remaining mangled names, and exported API", () => {
  const res = revSource(loginSample, "login.js");

  // Unchanged degraded submission
  const rawReport = analyzeStudentSubmission({
    studentSource: res.text,
    filename: "login.js",
    degradedSource: res.text,
    originalSource: loginSample,
    witness: res.witness,
  });
  assert.equal(rawReport.syntaxOk, true);
  assert.equal(rawReport.apiPreserved, true);
  assert.equal(rawReport.recoveredSymbols, 0);
  assert.ok(rawReport.remainingMangled.length > 0);

  // Student refactors nicely (using full original as gold submission)
  const goodReport = analyzeStudentSubmission({
    studentSource: loginSample,
    filename: "login.js",
    degradedSource: res.text,
    originalSource: loginSample,
    witness: res.witness,
  });
  assert.equal(goodReport.syntaxOk, true);
  assert.equal(goodReport.apiPreserved, true);
  assert.equal(goodReport.recoveredSymbols, goodReport.totalWitnessSymbols);
  assert.equal(goodReport.remainingMangled.length, 0);
  assert.ok(goodReport.legibility.deltaFromDegraded > 50);

  // Student breaks exported API by renaming verifyPassword
  const brokenApi = loginSample.replace("export function verifyPassword", "export function checkPwd");
  const apiReport = analyzeStudentSubmission({
    studentSource: brokenApi,
    filename: "login.js",
    degradedSource: res.text,
    originalSource: loginSample,
    witness: res.witness,
  });
  assert.equal(apiReport.syntaxOk, true);
  assert.equal(apiReport.apiPreserved, false);
  assert.deepEqual(apiReport.missingExports, ["verifyPassword"]);

  // Syntax error handled cleanly without executing code
  const badSyntax = analyzeStudentSubmission({
    studentSource: "export function broken( { return 1;",
    filename: "login.js",
  });
  assert.equal(badSyntax.syntaxOk, false);
  assert.ok(badSyntax.syntaxError);
});

test("generateClassroomHtml produces self-contained HTML and escapes script-closing sequences", () => {
  const tricky = `// </script><script>alert(1)</script>
export default function renderTag(label) {
  const out = "</script>" + label;
  return out;
}
`;
  const res = revSource(tricky, "tricky.js");
  const html = generateClassroomHtml([
    {
      filename: "tricky.js",
      degradedText: res.text,
      originalText: tricky,
      witness: res.witness,
    },
  ]);
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(html.includes('id="waste-data"'));
  // Raw </script> from source must be escaped inside JSON script tag
  const jsonStart = html.indexOf('id="waste-data"');
  const jsonEnd = html.indexOf("</script>", jsonStart);
  const embedded = html.slice(jsonStart, jsonEnd);
  assert.ok(!embedded.includes("</script>"));
  assert.ok(embedded.includes("\\u003c/script\\u003e"));

  // Inline client script must parse cleanly as valid JS (catches regex/template escaping bugs)
  const scriptStart = html.indexOf("<script>", jsonEnd) + "<script>".length;
  const scriptEnd = html.lastIndexOf("</script>");
  const scriptBody = html.slice(scriptStart, scriptEnd);
  assert.doesNotThrow(() => new Function(scriptBody));
  assert.ok(scriptBody.includes("/\\s+as\\s+/"));
  assert.ok(scriptBody.includes("\\p{ID_Start}"));
  assert.ok(scriptBody.includes("&quot;") && scriptBody.includes("&#39;"));
});

test("export * re-exports are counted by the static API check", () => {
  const withStar = `export * from "./a.js";\nexport default 1;\n`;
  const anotherStar = `export * from "./b.js";\nexport default 1;\n`;
  const noStar = `export default 1;\n`;

  const same = analyzeStudentSubmission({
    studentSource: anotherStar,
    filename: "x.js",
    originalSource: withStar,
  });
  assert.equal(same.starReexportsMatch, true);
  assert.equal(same.apiPreserved, true);

  const dropped = analyzeStudentSubmission({
    studentSource: noStar,
    filename: "x.js",
    originalSource: withStar,
  });
  assert.equal(dropped.starReexportsMatch, false);
  assert.equal(dropped.apiPreserved, false);
});

test("CLI end-to-end: reveal, teach pack, verify teacher bundle, teach check, teach page", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waste-teach-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "login.js"), loginSample);

  // 1. rev + reveal --list + reveal --only comments
  let r = run(dir, "rev", "src/login.js");
  assert.equal(r.status, 0, r.stderr);

  r = run(dir, "reveal", ".waste/src/login.js", "--list");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /sub_/);
  assert.ok(!r.stdout.includes("-> login"), "--list should hide original names by default");

  r = run(dir, "reveal", ".waste/src/login.js", "--list", "--show-answers");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /-> login/);

  r = run(dir, "reveal", ".waste/src/login.js", "--only", "comments");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("Never store plaintext passwords"));
  assert.ok(r.stdout.includes("arg_1"));

  // 2. teach pack -> student/ + teacher/ + classroom.html
  r = run(dir, "teach", "pack", "src/login.js", "-o", "course-week1");
  assert.equal(r.status, 0, r.stderr);
  const studentFile = path.join(dir, "course-week1", "student", "src", "login.js");
  const classroomHtml = path.join(dir, "course-week1", "teacher", "classroom.html");
  assert.ok(fs.existsSync(studentFile));
  assert.ok(!fs.existsSync(studentFile + ".waste.json"), "student folder must not leak witness");
  assert.ok(fs.existsSync(path.join(dir, "course-week1", "student", "README.md")));
  assert.ok(fs.existsSync(path.join(dir, "course-week1", "teacher", "ANSWER_KEY.md")));
  assert.ok(fs.existsSync(classroomHtml));

  // Teacher waste artifacts pass `waste verify`
  r = run(dir, "verify", "--out", "course-week1/teacher/waste");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\/1 receipts verified/);

  // 3. teach check against bundle (using original as simulated student solution)
  const solved = path.join(dir, "student-solved.js");
  fs.writeFileSync(solved, loginSample);
  r = run(dir, "teach", "check", "student-solved.js", "--bundle", "course-week1", "--json");
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.syntaxOk, true);
  assert.equal(report.apiPreserved, true);
  assert.equal(report.remainingMangled.length, 0);

  // 4. teach page directly from source file
  r = run(dir, "teach", "page", "src/login.js", "-o", "demo-lab.html");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(dir, "demo-lab.html")));
  assert.ok(fs.readFileSync(path.join(dir, "demo-lab.html"), "utf8").includes("Lossless Waste"));

  fs.rmSync(dir, { recursive: true, force: true });
});

test("teach pack stays verifiable and restorable after the bundle is moved", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waste-move-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "login.js"), loginSample);

  let r = run(dir, "teach", "pack", "src/login.js", "-o", "bundle");
  assert.equal(r.status, 0, r.stderr);
  fs.renameSync(path.join(dir, "bundle"), path.join(dir, "moved"));

  r = run(dir, "verify", "--out", "moved/teacher/waste");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\/1 receipts verified/);

  r = run(dir, "restore", "moved/teacher/waste/src/login.js");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    fs.readFileSync(
      path.join(dir, "moved", "teacher", "waste", "restored", "src", "login.js"),
      "utf8"
    ),
    loginSample
  );
  assert.ok(!fs.existsSync(path.join(dir, "bundle")), "old bundle path must not be recreated");

  const receiptName = fs
    .readdirSync(path.join(dir, "moved", "teacher", "waste", "receipts"))
    .find((n) => n.endsWith(".json"));
  const receiptId = receiptName.slice(0, -".json".length);
  r = run(dir, "teach", "page", "moved/teacher/waste/src/login.js", "-o", "lab.html");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.readFileSync(path.join(dir, "lab.html"), "utf8").includes(receiptId));

  fs.rmSync(dir, { recursive: true, force: true });
});

test("teach pack clears stale receipts when re-packing the same directory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waste-repack-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "login.js"), loginSample);

  let r = run(dir, "teach", "pack", "src/login.js", "-o", "bundle");
  assert.equal(r.status, 0, r.stderr);
  fs.appendFileSync(path.join(dir, "src", "login.js"), "\n// repack tweak\n");
  r = run(dir, "teach", "pack", "src/login.js", "-o", "bundle");
  assert.equal(r.status, 0, r.stderr);

  const receiptsDir = path.join(dir, "bundle", "teacher", "waste", "receipts");
  const receipts = fs.readdirSync(receiptsDir).filter((n) => n.endsWith(".json"));
  assert.equal(receipts.length, 1);

  r = run(dir, "verify", "--out", "bundle/teacher/waste");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\/1 receipts verified/);

  fs.rmSync(dir, { recursive: true, force: true });
});
