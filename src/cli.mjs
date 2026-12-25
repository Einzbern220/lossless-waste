import fs from "node:fs";
import path from "node:path";
import { revSource, restoreRevision, REV_EXTENSIONS } from "./rev.mjs";
import { legibility } from "./core/legibility.mjs";
import { rotBuffer, restoreRot, ROT_EXTENSIONS } from "./rot.mjs";
import { walkInputs, ensureDir, readJson, writeJson } from "./core/fs.mjs";
import { sha256, shortHash } from "./core/hash.mjs";
import {
  groupRevealSteps,
  revealRevision,
  analyzeStudentSubmission,
  packTeachingBundle,
  REVEAL_CATEGORIES,
} from "./teach.mjs";
import { generateClassroomHtml } from "./teach-page.mjs";

const VERSION = "0.1.0";

const USAGE = `waste ${VERSION} — Lossless Waste. We never destroy anything. We only waste it.

Usage:
  waste rev <paths...>        Make source code look decompiled. Comments die, names become
                              sub_4f2a1 / v1 / arg_1. Reversible; witness stored alongside.
  waste restore <paths...>    Restore degraded files from their witness (.waste.json).
  waste reveal <degraded>     Partially reveal a rev-degraded file (by category, step, or symbol).
  waste rot <images...>       Make images visibly worse (one pass). Witness keeps the original.
  waste verify                Re-check every receipt: hashes + byte-exact restore.
  waste receipts [--json]     List waste receipts.
  waste teach <subcommand>    Classroom tools: pack, check, page.
  waste version | help

Teaching subcommands:
  waste teach pack <paths...> [-o <dir>]
                              Build student/ (no spoilers) + teacher/ (key, receipts, classroom.html).
  waste teach check <file> [--bundle <dir> | --original <f> --witness <w>] [--json]
                              Statically evaluate a student's refactored file (never executes code).
  waste teach page <paths...> [-o <html-file>]
                              Generate a single-file offline interactive classroom lab HTML page.

Options:
  -o, --out <dir|file>        Output root for rev/rot/teach pack (default: .waste / .waste-teach)
                              For restore/reveal/teach page: destination file or directory.
  --quality <n>               rot only: integer 1..100 (default 30)
  --only <cats>               reveal only: comma list of ${REVEAL_CATEGORIES.join(",")}
  --step <n>                  reveal only: reveal first n ordered groups
  --symbols <names>           reveal only: comma list of mangled names (e.g. sub_51fdb,v1)
  --list                      reveal only: list reveal steps (add --show-answers for originals)
  --bundle <dir>              teach check: auto-resolve reference files from a teach pack bundle
  --original <file>           teach check: reference original file
  --degraded <file>           teach check: reference degraded file
  --witness <file>            teach check: reference .waste.json witness
  --json                      receipts / teach check: machine-readable output
  --quiet                     suppress progress output

Default layout:
  .waste/<source path>             degraded copy (original is never touched)
  .waste/<source path>.waste.json  witness (what was removed, enough to restore)
  .waste/receipts/<id>.json        waste receipt (hashes + metrics + contract result)
  .waste/restored/<source path>    restore target
`;

const VALUE_FLAGS = new Set([
  "-o",
  "--out",
  "--quality",
  "--only",
  "--step",
  "--symbols",
  "--bundle",
  "--original",
  "--degraded",
  "--witness",
]);

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a === "-h" || a === "--help") {
      opts.help = true;
    } else if (a === "--json") {
      opts.json = true;
    } else if (a === "--quiet") {
      opts.quiet = true;
    } else if (a === "--list") {
      opts.list = true;
    } else if (a === "--show-answers") {
      opts.showAnswers = true;
    } else if (VALUE_FLAGS.has(a)) {
      const next = argv[++i];
      if (next === undefined) {
        throw new Error(`missing value for ${a}`);
      }
      const key = a === "-o" ? "out" : a.slice(2);
      opts[key] = next;
    } else if (a.startsWith("--") && a.includes("=")) {
      const eq = a.indexOf("=");
      const flag = a.slice(0, eq);
      if (!VALUE_FLAGS.has(flag)) {
        throw new Error(`unknown option: ${flag}`);
      }
      const val = a.slice(eq + 1);
      if (val === "") {
        throw new Error(`missing value for ${flag}`);
      }
      opts[flag.slice(2)] = val;
    } else if (a.startsWith("-")) {
      throw new Error(`unknown option: ${a}`);
    } else {
      pos.push(a);
    }
  }
  return { opts, pos };
}

function rel(cwd, abs) {
  return path.relative(cwd, abs).split(path.sep).join("/");
}

function kb(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function safeLegibility(source, filename) {
  try {
    return legibility(source, filename);
  } catch {
    return null;
  }
}

function receiptId(operator, sourceSha, resultSha, witnessSha) {
  return shortHash([operator, sourceSha, resultSha, witnessSha].join("|"), 12);
}

// A re-run on the same source supersedes its previous receipt. Keep the old
// one under receipts/archive/ instead of letting it poison `waste verify`.
function supersedeReceipts(receiptsDir, sourcePath, keepId) {
  if (!fs.existsSync(receiptsDir)) return;
  for (const name of fs.readdirSync(receiptsDir)) {
    if (!name.endsWith(".json")) continue;
    const abs = path.join(receiptsDir, name);
    let rec;
    try {
      rec = readJson(abs);
    } catch {
      continue;
    }
    if (rec?.source?.path !== sourcePath || rec.id === keepId) continue;
    const archiveDir = path.join(receiptsDir, "archive");
    ensureDir(archiveDir);
    const dest = path.join(archiveDir, `${rec.id}.json`);
    fs.rmSync(dest, { force: true });
    fs.renameSync(abs, dest);
  }
}

function serializeJsonBuffer(value) {
  return Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");
}

async function runRev(pos, opts) {
  const cwd = process.cwd();
  if (!pos.length) throw new Error("rev: no input paths (try: waste rev src/)");
  const outRootAbs = path.resolve(cwd, opts.out ?? ".waste");
  const files = walkInputs(pos, REV_EXTENSIONS, cwd).filter(
    (f) => !f.abs.startsWith(outRootAbs + path.sep)
  );
  if (!files.length) throw new Error("rev: no matching source files");

  let failures = 0;
  for (const f of files) {
    const source = fs.readFileSync(f.abs, "utf8");
    if (source.includes("\u0000")) {
      console.log(`skip ${f.rel} (binary?)`);
      continue;
    }

    let res;
    try {
      res = revSource(source, f.rel);
    } catch (e) {
      console.error(`fail ${f.rel}: ${e.message}`);
      failures++;
      continue;
    }

    if (restoreRevision(res.text, res.witness) !== source) {
      console.error(`fail ${f.rel}: self-check failed, refusing to write`);
      failures++;
      continue;
    }

    const before = safeLegibility(source, f.rel);
    const after = safeLegibility(res.text, f.rel);
    const inSha = sha256(source);
    const outSha = sha256(res.text);
    const sourceBytes = Buffer.byteLength(source);
    const resultBytes = Buffer.byteLength(res.text);

    const outAbs = path.join(outRootAbs, f.rel);
    ensureDir(path.dirname(outAbs));
    fs.writeFileSync(outAbs, res.text, "utf8");

    const witnessAbs = outAbs + ".waste.json";
    const witness = {
      ...res.witness,
      outRoot: rel(cwd, outRootAbs) || ".",
      source: f.rel,
      result: rel(cwd, outAbs),
      sourceSha256: inSha,
      resultSha256: outSha,
    };
    const witnessBuf = serializeJsonBuffer(witness);
    fs.writeFileSync(witnessAbs, witnessBuf);

    const base = {
      operator: "rev",
      source: { path: f.rel, sha256: inSha, bytes: sourceBytes },
      result: { path: witness.result, sha256: outSha, bytes: resultBytes },
      witness: {
        path: rel(cwd, witnessAbs),
        sha256: sha256(witnessBuf),
        bytes: witnessBuf.length,
      },
      outRoot: witness.outRoot,
    };
    const id = receiptId(base.operator, inSha, outSha, base.witness.sha256);
    const receipt = {
      schema: "waste-receipt/v0.1",
      id,
      createdAt: new Date().toISOString(),
      ...base,
      metrics: {
        legibility: {
          before: before?.score ?? null,
          after: after?.score ?? null,
          formula: "legibility/v0.1",
        },
        commentsRemoved: res.stats.commentsRemoved,
        renamedBindings: res.stats.renamedBindings,
        renameOps: res.stats.renameOps,
        skippedBindings: res.stats.skippedBindings,
        notes: res.witness.notes,
      },
      contract: {
        reversible: true,
        restoreVerified: true,
        netWasteVerified: resultBytes + witnessBuf.length > sourceBytes,
        legibilityDropped:
          before !== null && after !== null ? after.score < before.score : null,
        witnessCarries: "only the bytes removed or replaced",
      },
    };
    const receiptsDir = path.join(outRootAbs, "receipts");
    supersedeReceipts(receiptsDir, f.rel, id);
    writeJson(path.join(receiptsDir, `${id}.json`), receipt);

    if (!opts.quiet) {
      const leg = receipt.metrics.legibility;
      console.log(`rev  ${f.rel}`);
      console.log(`  -> ${witness.result}`);
      if (leg.before !== null && leg.after !== null) {
        console.log(`  legibility ${leg.before} -> ${leg.after} (heuristic, v0.1)`);
      }
      console.log(
        `  renamed ${res.stats.renamedBindings} bindings (${res.stats.renameOps} edits), removed ${res.stats.commentsRemoved} comments`
      );
      console.log(
        `  witness ${kb(witnessBuf.length)} (source ${kb(sourceBytes)})`
      );
      console.log(`  receipt ${id}`);
    }
  }

  if (failures) process.exitCode = 1;
}

async function runRot(pos, opts) {
  const cwd = process.cwd();
  if (!pos.length) throw new Error("rot: no input paths (try: waste rot assets/)");
  const quality = opts.quality === undefined ? 30 : Number(opts.quality);
  if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
    throw new Error("rot: --quality must be a number between 1 and 100");
  }
  const q = Math.floor(quality);
  const outRootAbs = path.resolve(cwd, opts.out ?? ".waste");
  const files = walkInputs(pos, ROT_EXTENSIONS, cwd).filter(
    (f) => !f.abs.startsWith(outRootAbs + path.sep)
  );
  if (!files.length) throw new Error("rot: no matching image files");

  let failures = 0;
  for (const f of files) {
    const buf = fs.readFileSync(f.abs);
    let degraded;
    try {
      degraded = await rotBuffer(buf, f.rel, { quality: q });
    } catch (e) {
      console.error(`fail ${f.rel}: ${e.message}`);
      failures++;
      continue;
    }
    const inSha = sha256(buf);
    const outSha = sha256(degraded);
    const outAbs = path.join(outRootAbs, f.rel);
    ensureDir(path.dirname(outAbs));
    fs.writeFileSync(outAbs, degraded);

    const witnessAbs = outAbs + ".waste.json";
    const witness = {
      schema: "waste-witness/v0.1",
      operator: "rot",
      encoding: "base64",
      originalBase64: buf.toString("base64"),
      params: { quality: q },
      outRoot: rel(cwd, outRootAbs) || ".",
      source: f.rel,
      result: rel(cwd, outAbs),
      sourceSha256: inSha,
      resultSha256: outSha,
    };
    if (sha256(restoreRot(witness)) !== inSha) {
      console.error(`fail ${f.rel}: self-check failed`);
      failures++;
      continue;
    }
    const witnessBuf = serializeJsonBuffer(witness);
    fs.writeFileSync(witnessAbs, witnessBuf);

    const base = {
      operator: "rot",
      source: { path: f.rel, sha256: inSha, bytes: buf.length },
      result: { path: witness.result, sha256: outSha, bytes: degraded.length },
      witness: {
        path: rel(cwd, witnessAbs),
        sha256: sha256(witnessBuf),
        bytes: witnessBuf.length,
      },
      outRoot: witness.outRoot,
    };
    const id = receiptId(base.operator, inSha, outSha, base.witness.sha256);
    const receipt = {
      schema: "waste-receipt/v0.1",
      id,
      createdAt: new Date().toISOString(),
      ...base,
      metrics: {
        quality: witness.params.quality,
        bytesBefore: buf.length,
        bytesAfter: degraded.length,
        bytesDelta: degraded.length - buf.length,
      },
      contract: {
        reversible: true,
        restoreVerified: true,
        netWasteVerified: degraded.length + witnessBuf.length > buf.length,
        witnessCarries: "the forensic original image",
      },
    };
    const receiptsDir = path.join(outRootAbs, "receipts");
    supersedeReceipts(receiptsDir, f.rel, id);
    writeJson(path.join(receiptsDir, `${id}.json`), receipt);

    if (!opts.quiet) {
      console.log(`rot  ${f.rel}`);
      console.log(`  -> ${witness.result}`);
      console.log(
        `  ${kb(buf.length)} -> ${kb(degraded.length)} at quality ${witness.params.quality}`
      );
      console.log(`  witness ${kb(witnessBuf.length)} (carries the original)`);
      console.log(`  receipt ${id}`);
    }
  }

  if (failures) process.exitCode = 1;
}

function readWitnessNextTo(abs) {
  const witnessAbs = abs + ".waste.json";
  if (!fs.existsSync(witnessAbs)) {
    const cwd = process.cwd();
    throw new Error(
      `no witness next to ${path.relative(cwd, abs)} (expected ${path.relative(cwd, witnessAbs)})`
    );
  }
  return { witnessAbs, witness: readJson(witnessAbs) };
}

// The degraded file always lives at <outRoot>/<witness.source>. Deriving the
// root from the file itself keeps restore/teach page working after a output
// root (e.g. a teach bundle) has been moved or renamed.
function inferOutRoot(degradedAbs, witness, cwd) {
  if (witness?.source) {
    const suffix = path.sep + witness.source.split("/").join(path.sep);
    if (degradedAbs.toLowerCase().endsWith(suffix.toLowerCase())) {
      return degradedAbs.slice(0, degradedAbs.length - suffix.length);
    }
  }
  return path.resolve(cwd, witness?.outRoot ?? ".waste");
}

// Receipt paths are stored relative to the cwd at creation time. If the whole
// output root was moved, resolve the same path relative to the root we are
// verifying (when that file exists there).
function resolveReceiptPath(outRootAbs, receipt, storedPath, cwd) {
  if (!storedPath) return null;
  if (receipt?.outRoot) {
    const relPath = path.relative(receipt.outRoot, storedPath);
    if (relPath && !relPath.startsWith("..") && !path.isAbsolute(relPath)) {
      const candidate = path.resolve(outRootAbs, relPath);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return path.resolve(cwd, storedPath);
}

function verifyDegradedAgainstWitness(degradedBuf, witness, label) {
  if (witness.resultSha256 && sha256(degradedBuf) !== witness.resultSha256) {
    throw new Error(`degraded file does not match witness (${label})`);
  }
}

function restoreInMemory(resultAbs, witness, degradedBuf = null) {
  const buf = degradedBuf ?? fs.readFileSync(resultAbs);
  if (witness.operator === "rev") {
    return restoreRevision(buf.toString("utf8"), witness);
  }
  if (witness.operator === "rot") {
    return restoreRot(witness);
  }
  throw new Error(`unknown witness operator: ${witness.operator}`);
}

async function runRestore(pos, opts) {
  const cwd = process.cwd();
  if (!pos.length) throw new Error("restore: no degraded files given");
  for (const arg of pos) {
    const abs = path.resolve(cwd, arg);
    if (!fs.existsSync(abs)) throw new Error(`no such file: ${arg}`);
    const { witness } = readWitnessNextTo(abs);
    const degradedBuf = fs.readFileSync(abs);
    verifyDegradedAgainstWitness(degradedBuf, witness, arg);
    const restored = restoreInMemory(abs, witness, degradedBuf);
    const restoredSha = sha256(restored);
    if (restoredSha !== witness.sourceSha256) {
      throw new Error(`restored bytes do not match witness (${arg})`);
    }

    let dest;
    if (opts.out) {
      const outAbs = path.resolve(cwd, opts.out);
      if (pos.length === 1 && (!fs.existsSync(outAbs) || fs.statSync(outAbs).isFile())) {
        dest = outAbs;
      } else {
        dest = path.join(outAbs, witness.source);
      }
    } else {
      dest = path.join(inferOutRoot(abs, witness, cwd), "restored", witness.source);
    }
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, restored);
    console.log(
      `ok restored ${witness.source} -> ${rel(cwd, dest)} (sha256 ${restoredSha.slice(0, 12)}…)`
    );
  }
}

async function runReveal(pos, opts) {
  const cwd = process.cwd();
  if (pos.length !== 1) {
    throw new Error("reveal: pass exactly one degraded rev file");
  }
  const arg = pos[0];
  const abs = path.resolve(cwd, arg);
  if (!fs.existsSync(abs)) throw new Error(`no such file: ${arg}`);
  const { witness } = readWitnessNextTo(abs);
  if (witness.operator !== "rev") {
    throw new Error(`reveal: only rev witnesses support partial reveal (got ${witness.operator})`);
  }
  const degradedBuf = fs.readFileSync(abs);
  verifyDegradedAgainstWitness(degradedBuf, witness, arg);
  const degradedText = degradedBuf.toString("utf8");

  if (opts.list) {
    const steps = groupRevealSteps(witness);
    for (const s of steps) {
      const detail =
        s.kind === "comment"
          ? `comments (${s.occurrences})`
          : opts.showAnswers
            ? `${s.mangled} -> ${s.original} (${s.occurrences} occ.)`
            : `${s.mangled} (${s.occurrences} occ.)`;
      console.log(`${String(s.index).padStart(2)}. [${s.kind.padEnd(8)}] ${detail}`);
    }
    return;
  }

  const symbols = opts.symbols
    ? opts.symbols
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const res = revealRevision(degradedText, witness, {
    only: opts.only,
    step: opts.step,
    symbols,
  });

  const legBefore = safeLegibility(degradedText, witness.source ?? arg);
  const legNow = safeLegibility(res.text, witness.source ?? arg);
  const summary =
    `reveal ${witness.source ?? arg}: ${res.revealedEdits}/${res.totalEdits} edits` +
    ` (${res.revealedSteps}/${res.totalSteps} groups)` +
    (legBefore && legNow ? `, legibility ${legBefore.score} -> ${legNow.score}` : "");

  if (opts.out) {
    const dest = path.resolve(cwd, opts.out);
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, res.text, "utf8");
    if (!opts.quiet) {
      console.log(`${summary} -> ${rel(cwd, dest)}`);
    }
  } else {
    process.stdout.write(res.text);
    if (!opts.quiet) {
      console.error(`\n# ${summary}`);
    }
  }
}

function findReceiptForWitness(outRootAbs, sourcePath) {
  const dir = path.join(outRootAbs, "receipts");
  if (!fs.existsSync(dir)) return null;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const rec = readJson(path.join(dir, name));
      if (rec?.source?.path === sourcePath) return rec;
    } catch {
      /* ignore malformed */
    }
  }
  return null;
}

async function runTeach(pos, opts) {
  const [sub, ...rest] = pos;
  const cwd = process.cwd();
  if (!sub || sub === "help") {
    console.log(USAGE);
    return;
  }

  if (sub === "pack") {
    if (!rest.length) throw new Error("teach pack: no input paths (try: waste teach pack examples/src/)");
    const outRootAbs = path.resolve(cwd, opts.out ?? ".waste-teach");
    const files = walkInputs(rest, REV_EXTENSIONS, cwd).filter(
      (f) => !f.abs.startsWith(outRootAbs + path.sep)
    );
    if (!files.length) throw new Error("teach pack: no matching source files");
    const bundle = packTeachingBundle({
      files,
      outRootAbs,
      cwd,
      generateHtml: generateClassroomHtml,
    });
    if (!opts.quiet) {
      console.log(`teach pack (${bundle.entries.length} file${bundle.entries.length === 1 ? "" : "s"})`);
      console.log(`  student bundle -> ${rel(cwd, bundle.studentRoot)}/`);
      console.log(`  teacher kit    -> ${rel(cwd, bundle.teacherRoot)}/`);
      if (bundle.htmlPath) {
        console.log(`  classroom lab  -> ${rel(cwd, bundle.htmlPath)}`);
      }
      console.log(`  verify command -> waste verify --out ${rel(cwd, bundle.wasteRoot)}`);
    }
    return;
  }

  if (sub === "check") {
    if (rest.length !== 1) {
      throw new Error("teach check: pass exactly one student file");
    }
    const studentAbs = path.resolve(cwd, rest[0]);
    if (!fs.existsSync(studentAbs)) throw new Error(`no such file: ${rest[0]}`);
    const studentSource = fs.readFileSync(studentAbs, "utf8");

    let originalSource = opts.original ? fs.readFileSync(path.resolve(cwd, opts.original), "utf8") : null;
    let degradedSource = opts.degraded ? fs.readFileSync(path.resolve(cwd, opts.degraded), "utf8") : null;
    let witness = opts.witness ? readJson(path.resolve(cwd, opts.witness)) : null;

    if (opts.bundle) {
      const bundleAbs = path.resolve(cwd, opts.bundle);
      const manifestPath = path.join(bundleAbs, "teacher", "manifest.json");
      if (!fs.existsSync(manifestPath)) {
        throw new Error(`no teacher/manifest.json under bundle ${opts.bundle}`);
      }
      const manifest = readJson(manifestPath);
      const relStudent = rel(path.join(bundleAbs, "student"), studentAbs);
      const base = path.basename(studentAbs);
      let entry = manifest.files.find((f) => f.sourcePath === relStudent) ?? null;
      if (!entry) {
        const byBase = manifest.files.filter((f) => path.basename(f.sourcePath) === base);
        if (byBase.length === 1) {
          entry = byBase[0];
        } else if (byBase.length > 1) {
          throw new Error(
            `ambiguous bundle match for ${rest[0]}: ${byBase.map((f) => f.sourcePath).join(", ")}`
          );
        } else if (manifest.files.length === 1) {
          entry = manifest.files[0];
        }
      }
      if (!entry) {
        throw new Error(`could not match ${rest[0]} against bundle ${opts.bundle}`);
      }
      if (!originalSource) {
        originalSource = fs.readFileSync(path.join(bundleAbs, entry.originalPath), "utf8");
      }
      if (!degradedSource) {
        degradedSource = fs.readFileSync(path.join(bundleAbs, entry.degradedPath), "utf8");
      }
      if (!witness) {
        witness = readJson(path.join(bundleAbs, entry.witnessPath));
      }
    }

    const report = analyzeStudentSubmission({
      studentSource,
      filename: rest[0],
      degradedSource,
      originalSource,
      witness,
    });

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`check ${rest[0]}`);
      console.log(`  syntax       : ${report.syntaxOk ? "ok" : `FAIL (${report.syntaxError})`}`);
      if (report.syntaxOk) {
        console.log(
          `  exported API : ${report.apiPreserved ? "preserved" : `CHANGED (missing: ${report.missingExports.join(", ") || "none"})`}`
        );
        const leg = report.legibility;
        const deltaStr =
          leg.deltaFromDegraded !== null
            ? ` (${leg.deltaFromDegraded >= 0 ? "+" : ""}${leg.deltaFromDegraded} vs degraded)`
            : "";
        const origStr = leg.original !== null ? `, original ${leg.original}` : "";
        console.log(`  legibility   : ${leg.student}${deltaStr}${origStr}`);
        if (report.totalWitnessSymbols > 0) {
          console.log(
            `  symbols      : ${report.recoveredSymbols}/${report.totalWitnessSymbols} mangled names replaced`
          );
        }
        console.log(
          `  remaining    : ${report.remainingMangled.length ? report.remainingMangled.join(", ") : "(none)"}`
        );
        console.log(`  comments     : ${report.commentsAdded ? "present" : "none"}`);
      }
    }

    if (!report.syntaxOk || !report.apiPreserved) {
      process.exitCode = 1;
    }
    return;
  }

  if (sub === "page") {
    if (!rest.length) {
      throw new Error("teach page: pass one or more source or degraded files");
    }
    const items = [];
    for (const arg of rest) {
      const abs = path.resolve(cwd, arg);
      if (!fs.existsSync(abs)) throw new Error(`no such file: ${arg}`);
      const witnessCandidate = abs + ".waste.json";
      if (fs.existsSync(witnessCandidate)) {
        const witness = readJson(witnessCandidate);
        if (witness.operator !== "rev") {
          throw new Error(`teach page: only rev files are supported (${arg})`);
        }
        const degradedBuf = fs.readFileSync(abs);
        verifyDegradedAgainstWitness(degradedBuf, witness, arg);
        const degradedText = degradedBuf.toString("utf8");
        const originalText = restoreRevision(degradedText, witness);
        const outRootAbs = inferOutRoot(abs, witness, cwd);
        const receipt = findReceiptForWitness(outRootAbs, witness.source);
        items.push({
          filename: witness.source ?? rel(cwd, abs),
          degradedText,
          originalText,
          witness,
          receipt,
          legibilityBefore: safeLegibility(originalText, witness.source ?? arg),
          legibilityAfter: safeLegibility(degradedText, witness.source ?? arg),
        });
      } else {
        const files = walkInputs([arg], REV_EXTENSIONS, cwd);
        for (const f of files) {
          const source = fs.readFileSync(f.abs, "utf8");
          if (source.includes("\u0000")) continue;
          const res = revSource(source, f.rel);
          const inSha = sha256(source);
          const outSha = sha256(res.text);
          const witness = {
            ...res.witness,
            source: f.rel,
            sourceSha256: inSha,
            resultSha256: outSha,
          };
          const witnessBuf = serializeJsonBuffer(witness);
          const id = receiptId("rev", inSha, outSha, sha256(witnessBuf));
          items.push({
            filename: f.rel,
            degradedText: res.text,
            originalText: source,
            witness,
            receipt: {
              id,
              source: { path: f.rel, sha256: inSha, bytes: Buffer.byteLength(source) },
              result: { path: f.rel, sha256: outSha, bytes: Buffer.byteLength(res.text) },
              witness: { sha256: sha256(witnessBuf), bytes: witnessBuf.length },
            },
            legibilityBefore: safeLegibility(source, f.rel),
            legibilityAfter: safeLegibility(res.text, f.rel),
          });
        }
      }
    }
    if (!items.length) throw new Error("teach page: no matching JS/TS files");
    const html = generateClassroomHtml(items);
    const dest = path.resolve(cwd, opts.out ?? path.join(".waste", "classroom.html"));
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, html, "utf8");
    if (!opts.quiet) {
      console.log(`teach page (${items.length} file${items.length === 1 ? "" : "s"}) -> ${rel(cwd, dest)}`);
    }
    return;
  }

  throw new Error(`unknown teach subcommand: ${sub} (expected: pack, check, page)`);
}

async function runVerify(opts) {
  const cwd = process.cwd();
  const outRootAbs = path.resolve(cwd, opts.out ?? ".waste");
  const dir = path.join(outRootAbs, "receipts");
  if (!fs.existsSync(dir)) throw new Error(`no receipts under ${opts.out ?? ".waste"}/receipts`);
  const names = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort();
  if (!names.length) throw new Error("no receipts to verify");

  let failed = 0;
  for (const name of names) {
    const receipt = readJson(path.join(dir, name));
    const reasons = [];
    const resultAbs = resolveReceiptPath(outRootAbs, receipt, receipt.result.path, cwd);
    const witnessAbs = resolveReceiptPath(outRootAbs, receipt, receipt.witness.path, cwd);
    let witness = null;
    if (!resultAbs || !fs.existsSync(resultAbs)) {
      reasons.push("missing result");
    } else {
      const buf = fs.readFileSync(resultAbs);
      const resultSha = sha256(buf);
      if (resultSha !== receipt.result.sha256) reasons.push("result hash mismatch");
      if (!witnessAbs || !fs.existsSync(witnessAbs)) {
        reasons.push("missing witness");
      } else {
        const wbuf = fs.readFileSync(witnessAbs);
        if (sha256(wbuf) !== receipt.witness.sha256) reasons.push("witness hash mismatch");
        witness = JSON.parse(wbuf.toString("utf8"));
        if (witness.sourceSha256 !== receipt.source.sha256) {
          reasons.push("witness/receipt source mismatch");
        }
        if (witness.resultSha256 && witness.resultSha256 !== receipt.result.sha256) {
          reasons.push("witness/receipt result mismatch");
        }
        if (!reasons.length) {
          try {
            const restored = restoreInMemory(resultAbs, witness, buf);
            if (sha256(restored) !== receipt.source.sha256) {
              reasons.push("restore hash mismatch");
            }
          } catch (e) {
            reasons.push(`restore failed: ${e.message}`);
          }
        }
      }
    }
    if (reasons.length) {
      failed++;
      console.log(`FAIL ${receipt.id} ${receipt.source.path}: ${reasons.join("; ")}`);
    } else {
      const leg = receipt.metrics?.legibility;
      const extra = leg ? `, legibility ${leg.before} -> ${leg.after}` : "";
      console.log(`ok   ${receipt.id} ${receipt.source.path} (${receipt.operator}${extra})`);
    }
  }
  console.log(`${names.length - failed}/${names.length} receipts verified`);
  if (failed) process.exitCode = 1;
}

async function runReceipts(opts) {
  const cwd = process.cwd();
  const outRootAbs = path.resolve(cwd, opts.out ?? ".waste");
  const dir = path.join(outRootAbs, "receipts");
  if (!fs.existsSync(dir)) throw new Error(`no receipts under ${opts.out ?? ".waste"}/receipts`);
  const list = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .sort()
    .map((n) => readJson(path.join(dir, n)));
  if (opts.json) {
    console.log(JSON.stringify(list, null, 2));
    return;
  }
  if (!list.length) {
    console.log("(no receipts)");
    return;
  }
  for (const r of list) {
    const leg = r.metrics?.legibility;
    const tail = leg ? `  L.I. ${leg.before} -> ${leg.after}` : "";
    console.log(
      `${r.id}  ${r.operator.padEnd(3)}  ${r.source.path}  ${kb(r.source.bytes)} -> ${kb(r.result.bytes)}${tail}`
    );
  }
}

export async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "-h" || cmd === "--help") {
    console.log(USAGE);
    return;
  }
  if (cmd === "version" || cmd === "--version" || cmd === "-v") {
    console.log(VERSION);
    return;
  }
  const { opts, pos } = parseArgs(rest);
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  switch (cmd) {
    case "rev":
      await runRev(pos, opts);
      break;
    case "rot":
      await runRot(pos, opts);
      break;
    case "restore":
      await runRestore(pos, opts);
      break;
    case "reveal":
      await runReveal(pos, opts);
      break;
    case "teach":
      await runTeach(pos, opts);
      break;
    case "verify":
      await runVerify(opts);
      break;
    case "receipts":
      await runReceipts(opts);
      break;
    default:
      throw new Error(`unknown command: ${cmd} (try: waste help)`);
  }
}
