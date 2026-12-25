import fs from "node:fs";
import path from "node:path";
import { revSource, restoreRevision, REV_EXTENSIONS } from "./rev.mjs";
import { legibility } from "./core/legibility.mjs";
import { rotBuffer, restoreRot, ROT_EXTENSIONS } from "./rot.mjs";
import { walkInputs, ensureDir, readJson, writeJson } from "./core/fs.mjs";
import { sha256, shortHash } from "./core/hash.mjs";

const VERSION = "0.1.0";

const USAGE = `waste ${VERSION} — Lossless Waste. We never destroy anything. We only waste it.

Usage:
  waste rev <paths...>        Make source code look decompiled. Comments die, names become
                              sub_4f2a1 / v1 / arg_1. Reversible; witness stored alongside.
  waste restore <paths...>    Restore degraded files from their witness (.waste.json).
  waste rot <images...>       Make images visibly worse (one pass). Witness keeps the original.
  waste verify                Re-check every receipt: hashes + byte-exact restore.
  waste receipts [--json]     List waste receipts.
  waste version | help

Options:
  -o, --out <dir>             Output root for rev/rot (default: .waste)
                              For restore: destination file or directory.
  --quality <n>               rot only: 1..100 (default 30)
  --json                      receipts only: machine-readable output

Default layout:
  .waste/<source path>           degraded copy (original is never touched)
  .waste/<source path>.waste.json  witness (what was removed, enough to restore)
  .waste/receipts/<id>.json      waste receipt (hashes + metrics + contract result)
  .waste/restored/<source path>  restore target
`;

const VALUE_FLAGS = new Set(["-o", "--out", "--quality"]);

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
      dest = path.join(cwd, witness.outRoot ?? ".waste", "restored", witness.source);
    }
    ensureDir(path.dirname(dest));
    fs.writeFileSync(dest, restored);
    console.log(
      `ok restored ${witness.source} -> ${rel(cwd, dest)} (sha256 ${restoredSha.slice(0, 12)}…)`
    );
  }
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
    const resultAbs = path.resolve(cwd, receipt.result.path);
    const witnessAbs = path.resolve(cwd, receipt.witness.path);
    let witness = null;
    if (!fs.existsSync(resultAbs)) {
      reasons.push("missing result");
    } else {
      const buf = fs.readFileSync(resultAbs);
      if (sha256(buf) !== receipt.result.sha256) reasons.push("result hash mismatch");
      if (!fs.existsSync(witnessAbs)) {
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
