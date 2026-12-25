import fs from "node:fs";
import path from "node:path";
import traverse from "@babel/traverse";
import { parseSource, revSource, restoreRevision, restoreRevisionPartial } from "./rev.mjs";
import { legibility } from "./core/legibility.mjs";
import { ensureDir } from "./core/fs.mjs";
import { sha256, shortHash } from "./core/hash.mjs";

const MANGLED_RE = /^(?:v|arg|cls|sub)_?[0-9a-f]+$/i;

const CATEGORY_ALIASES = {
  comment: "comment",
  comments: "comment",
  function: "function",
  functions: "function",
  fn: "function",
  class: "class",
  classes: "class",
  cls: "class",
  param: "param",
  params: "param",
  arg: "param",
  args: "param",
  import: "import",
  imports: "import",
  var: "var",
  vars: "var",
  variable: "var",
  variables: "var",
  all: "all",
};

const KIND_ORDER = {
  function: 0,
  class: 1,
  import: 2,
  param: 3,
  var: 4,
  comment: 5,
};

export const REVEAL_CATEGORIES = ["comments", "functions", "classes", "imports", "params", "vars", "all"];

export function extractMangledName(edit) {
  if (typeof edit.mangled === "string" && edit.mangled) return edit.mangled;
  if (edit.why === "comment") return null;
  if (edit.why === "rename-shorthand") {
    const idx = edit.outText.lastIndexOf(":");
    return idx >= 0 ? edit.outText.slice(idx + 1).trim() : edit.outText;
  }
  if (edit.why === "rename-import") {
    const m = /\bas\s+([^\s]+)$/.exec(edit.outText);
    return m ? m[1] : edit.outText;
  }
  return edit.outText;
}

export function extractOriginalName(edit) {
  if (typeof edit.original === "string" && edit.original) return edit.original;
  return edit.inText;
}

export function classifyEditKind(edit) {
  if (edit.kind) return edit.kind;
  if (edit.why === "comment") return "comment";
  if (edit.why === "rename-import") return "import";
  const mangled = extractMangledName(edit) ?? "";
  if (mangled.startsWith("sub_")) return "function";
  if (mangled.startsWith("cls_")) return "class";
  if (mangled.startsWith("arg_")) return "param";
  return "var";
}

export function normalizeCategoryList(input) {
  const raw = Array.isArray(input)
    ? input
    : String(input ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
  if (!raw.length) return [];
  const out = new Set();
  for (const token of raw) {
    const mapped = CATEGORY_ALIASES[token.toLowerCase()];
    if (!mapped) {
      throw new Error(
        `unknown reveal category "${token}" (expected: ${REVEAL_CATEGORIES.join(", ")})`
      );
    }
    out.add(mapped);
  }
  return [...out];
}

// Group edits into pedagogically ordered reveal steps:
// functions -> classes -> imports -> params -> vars -> comments.
export function groupRevealSteps(witness) {
  if (witness?.operator !== "rev" || !Array.isArray(witness.edits)) {
    throw new Error("reveal only supports rev witnesses");
  }
  const byKey = new Map();
  const order = [];

  witness.edits.forEach((edit, idx) => {
    const kind = classifyEditKind(edit);
    if (kind === "comment") {
      const key = "comment:all";
      if (!byKey.has(key)) {
        const entry = {
          key,
          kind: "comment",
          mangled: null,
          original: null,
          label: "comments",
          editIndices: [],
        };
        byKey.set(key, entry);
        order.push(entry);
      }
      byKey.get(key).editIndices.push(idx);
      return;
    }

    const mangled = extractMangledName(edit);
    const original = extractOriginalName(edit);
    const key = `${kind}:${mangled}`;
    if (!byKey.has(key)) {
      const entry = {
        key,
        kind,
        mangled,
        original,
        label: `${mangled} -> ${original}`,
        editIndices: [],
      };
      byKey.set(key, entry);
      order.push(entry);
    }
    byKey.get(key).editIndices.push(idx);
  });

  order.sort((a, b) => {
    const diff = (KIND_ORDER[a.kind] ?? 99) - (KIND_ORDER[b.kind] ?? 99);
    if (diff !== 0) return diff;
    return a.editIndices[0] - b.editIndices[0];
  });

  return order.map((step, i) => ({
    index: i + 1,
    ...step,
    occurrences: step.editIndices.length,
  }));
}

export function revealRevision(degradedText, witness, options = {}) {
  const steps = groupRevealSteps(witness);
  const selectedIndices = new Set();
  const hasOnly = options.only !== undefined && options.only !== null;
  const hasStep = options.step !== undefined && options.step !== null;
  const hasSymbols = Array.isArray(options.symbols) && options.symbols.length > 0;

  if (!hasOnly && !hasStep && !hasSymbols) {
    // Default: reveal all when no filter is given
    for (let i = 0; i < witness.edits.length; i++) selectedIndices.add(i);
  } else {
    if (hasOnly) {
      const cats = new Set(normalizeCategoryList(options.only));
      if (cats.has("all")) {
        for (let i = 0; i < witness.edits.length; i++) selectedIndices.add(i);
      } else {
        witness.edits.forEach((edit, idx) => {
          if (cats.has(classifyEditKind(edit))) selectedIndices.add(idx);
        });
      }
    }
    if (hasStep) {
      const n = Number(options.step);
      if (!Number.isInteger(n) || n < 0) {
        throw new Error(`--step must be a non-negative integer (got ${options.step})`);
      }
      for (const s of steps.slice(0, n)) {
        for (const idx of s.editIndices) selectedIndices.add(idx);
      }
    }
    if (hasSymbols) {
      const want = new Set(options.symbols);
      for (const s of steps) {
        if (s.mangled && want.has(s.mangled)) {
          for (const idx of s.editIndices) selectedIndices.add(idx);
        }
      }
    }
  }

  const editToIndex = new Map();
  witness.edits.forEach((edit, idx) => editToIndex.set(edit, idx));

  const text = restoreRevisionPartial(degradedText, witness, (edit) =>
    selectedIndices.has(editToIndex.get(edit))
  );

  const revealedSteps = steps.filter((s) =>
    s.editIndices.every((idx) => selectedIndices.has(idx))
  ).length;

  return {
    text,
    revealedEdits: selectedIndices.size,
    totalEdits: witness.edits.length,
    revealedSteps,
    totalSteps: steps.length,
    steps,
  };
}

export function extractModuleExports(source, filename = "input.js") {
  const ast = parseSource(source, filename);
  const named = new Set();
  let hasDefault = false;
  let starReexports = 0;

  traverse(ast, {
    ExportDefaultDeclaration() {
      hasDefault = true;
    },
    ExportAllDeclaration() {
      starReexports++;
    },
    ExportNamedDeclaration(p) {
      const decl = p.node.declaration;
      if (decl) {
        if (decl.type === "FunctionDeclaration" || decl.type === "ClassDeclaration") {
          if (decl.id?.name) named.add(decl.id.name);
        } else if (decl.type === "VariableDeclaration") {
          for (const d of decl.declarations) {
            const collectPattern = (node) => {
              if (!node) return;
              if (node.type === "Identifier") named.add(node.name);
              else if (node.type === "ObjectPattern") {
                for (const prop of node.properties) {
                  if (prop.type === "RestElement") collectPattern(prop.argument);
                  else collectPattern(prop.value);
                }
              } else if (node.type === "ArrayPattern") {
                for (const el of node.elements) collectPattern(el);
              } else if (node.type === "AssignmentPattern") {
                collectPattern(node.left);
              } else if (node.type === "RestElement") {
                collectPattern(node.argument);
              }
            };
            collectPattern(d.id);
          }
        }
      }
      for (const spec of p.node.specifiers ?? []) {
        if (spec.type === "ExportSpecifier") {
          const expName =
            spec.exported.type === "Identifier"
              ? spec.exported.name
              : spec.exported.value;
          if (expName === "default") hasDefault = true;
          else if (expName) named.add(expName);
        } else if (spec.type === "ExportNamespaceSpecifier") {
          const expName =
            spec.exported.type === "Identifier"
              ? spec.exported.name
              : spec.exported.value;
          if (expName) named.add(expName);
        }
      }
    },
  });

  return { named: [...named].sort(), hasDefault, starReexports };
}

// Static evaluation of a student's refactored/renamed solution.
// Respects Contract C3: never executes student code.
export function analyzeStudentSubmission({
  studentSource,
  filename = "input.js",
  degradedSource = null,
  originalSource = null,
  witness = null,
}) {
  let studentAst;
  try {
    studentAst = parseSource(studentSource, filename);
  } catch (e) {
    return {
      syntaxOk: false,
      syntaxError: e.message,
      apiPreserved: false,
      legibility: null,
      remainingMangled: [],
      recoveredRatio: 0,
    };
  }

  const studentLeg = legibility(studentSource, filename);
  const degradedLeg = degradedSource ? legibility(degradedSource, filename) : null;
  const originalLeg = originalSource ? legibility(originalSource, filename) : null;

  const witnessMangled = new Set();
  if (witness?.edits) {
    for (const e of witness.edits) {
      const m = extractMangledName(e);
      if (m) witnessMangled.add(m);
    }
  }

  const remainingMangledSet = new Set();
  const remainingFromWitness = new Set();
  traverse(studentAst, {
    Identifier(p) {
      if (!p.isReferencedIdentifier() && !p.isBindingIdentifier()) return;
      const name = p.node.name;
      if (MANGLED_RE.test(name)) remainingMangledSet.add(name);
      if (witnessMangled.has(name)) remainingFromWitness.add(name);
    },
  });

  let apiPreserved = true;
  let missingExports = [];
  let extraExports = [];
  let defaultExportMatch = true;
  let starReexportsMatch = true;
  const refSource = originalSource ?? degradedSource;
  if (refSource) {
    const expected = extractModuleExports(refSource, filename);
    const actual = extractModuleExports(studentSource, filename);
    const actualSet = new Set(actual.named);
    const expectedSet = new Set(expected.named);
    missingExports = expected.named.filter((n) => !actualSet.has(n));
    extraExports = actual.named.filter((n) => !expectedSet.has(n));
    defaultExportMatch = expected.hasDefault === actual.hasDefault;
    starReexportsMatch = expected.starReexports === actual.starReexports;
    apiPreserved =
      missingExports.length === 0 && defaultExportMatch && starReexportsMatch;
  }

  const totalWitnessSymbols = witnessMangled.size;
  const recoveredSymbols = totalWitnessSymbols
    ? totalWitnessSymbols - remainingFromWitness.size
    : 0;
  const recoveredRatio = totalWitnessSymbols
    ? Number((recoveredSymbols / totalWitnessSymbols).toFixed(3))
    : remainingMangledSet.size === 0
      ? 1
      : 0;

  return {
    syntaxOk: true,
    syntaxError: null,
    apiPreserved,
    missingExports,
    extraExports,
    defaultExportMatch,
    starReexportsMatch,
    legibility: {
      degraded: degradedLeg?.score ?? null,
      student: studentLeg.score,
      original: originalLeg?.score ?? null,
      deltaFromDegraded:
        degradedLeg !== null ? studentLeg.score - degradedLeg.score : null,
      details: studentLeg,
    },
    commentsAdded: studentLeg.commentChars > 0,
    remainingMangled: [...remainingMangledSet].sort(),
    remainingFromWitness: [...remainingFromWitness].sort(),
    totalWitnessSymbols,
    recoveredSymbols,
    recoveredRatio,
  };
}

export function buildAnswerKeyMarkdown(entries) {
  const lines = [
    "# Teacher Answer Key",
    "",
    "Generated by `waste teach pack`. Keep this directory separate from `student/`.",
    "",
  ];
  for (const item of entries) {
    lines.push(`## \`${item.sourcePath}\``);
    lines.push("");
    lines.push(
      `- Legibility: **${item.legibility.before ?? "n/a"} → ${item.legibility.after ?? "n/a"}** (heuristic v0.1)`
    );
    lines.push(
      `- Stats: ${item.stats.renamedBindings} bindings renamed (${item.stats.renameOps} edits), ${item.stats.commentsRemoved} comments removed`
    );
    if (item.notes.length) {
      lines.push(`- Skipped / notes: ${item.notes.join("; ")}`);
    }
    lines.push("");
    const symbolSteps = item.steps.filter((s) => s.kind !== "comment");
    if (symbolSteps.length) {
      lines.push("| Step | Kind | Degraded Name | Original Name | Occurrences |");
      lines.push("| --- | --- | --- | --- | --- |");
      for (const s of symbolSteps) {
        lines.push(
          `| ${s.index} | ${s.kind} | \`${s.mangled}\` | \`${s.original}\` | ${s.occurrences} |`
        );
      }
      lines.push("");
    }
    const commentEdits = item.comments ?? [];
    if (commentEdits.length) {
      lines.push("### Removed Comments");
      lines.push("");
      for (const c of commentEdits) {
        lines.push("```js");
        lines.push(c.trimEnd());
        lines.push("```");
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

export function buildStudentReadmeMarkdown(entries) {
  const lines = [
    "# Code Reading & Refactoring Exercise",
    "",
    "The source files in this folder have been deterministically degraded with `lossless-waste`:",
    "comments were removed and internal identifiers were renamed to decompiler-style names (`sub_*`, `cls_*`, `arg_*`, `v*`).",
    "Runtime behavior and exported APIs remain intact.",
    "",
    "## Your Task",
    "",
    "1. Read each file carefully and deduce what it does from its control flow, APIs, and data shapes.",
    "2. Rename every `sub_*`, `cls_*`, `arg_*`, and `v*` identifier to clear, intention-revealing names.",
    "3. Keep all exported names (`export ...` / `export default`) unchanged so callers continue to work.",
    "4. Add concise comments explaining non-obvious invariants or edge cases.",
    "",
    "## Files Included",
    "",
  ];
  for (const item of entries) {
    lines.push(
      `- \`${item.sourcePath}\` (degraded legibility: ${item.legibility.after ?? "n/a"}/100, ${item.stats.renamedBindings} symbols to deduce)`
    );
  }
  lines.push("");
  return lines.join("\n");
}

export function packTeachingBundle({ files, outRootAbs, cwd, generateHtml }) {
  const studentRoot = path.join(outRootAbs, "student");
  const teacherRoot = path.join(outRootAbs, "teacher");
  const originalsRoot = path.join(teacherRoot, "originals");
  const wasteRoot = path.join(teacherRoot, "waste");
  const receiptsDir = path.join(wasteRoot, "receipts");

  ensureDir(studentRoot);
  ensureDir(originalsRoot);
  // A pack is built from scratch. Drop receipts from earlier packs so a
  // re-pack cannot leave stale entries that make `waste verify` fail.
  fs.rmSync(receiptsDir, { recursive: true, force: true });
  ensureDir(receiptsDir);

  const manifestEntries = [];
  const pageItems = [];

  for (const f of files) {
    const source = fs.readFileSync(f.abs, "utf8");
    if (source.includes("\u0000")) continue;

    const res = revSource(source, f.rel);
    if (restoreRevision(res.text, res.witness) !== source) {
      throw new Error(`self-check failed for ${f.rel}`);
    }

    const before = legibility(source, f.rel);
    const after = legibility(res.text, f.rel);
    const inSha = sha256(source);
    const outSha = sha256(res.text);

    // 1. Write student degraded copy (no witness, no spoilers)
    const studentAbs = path.join(studentRoot, f.rel);
    ensureDir(path.dirname(studentAbs));
    fs.writeFileSync(studentAbs, res.text, "utf8");

    // 2. Write teacher original copy
    const origAbs = path.join(originalsRoot, f.rel);
    ensureDir(path.dirname(origAbs));
    fs.writeFileSync(origAbs, source, "utf8");

    // 3. Write verifiable waste layout under teacher/waste
    const wasteFileAbs = path.join(wasteRoot, f.rel);
    ensureDir(path.dirname(wasteFileAbs));
    fs.writeFileSync(wasteFileAbs, res.text, "utf8");

    const relFromCwd = (p) => path.relative(cwd, p).split(path.sep).join("/");
    const witnessAbs = wasteFileAbs + ".waste.json";
    const witness = {
      ...res.witness,
      outRoot: relFromCwd(wasteRoot) || ".",
      source: f.rel,
      result: relFromCwd(wasteFileAbs),
      sourceSha256: inSha,
      resultSha256: outSha,
    };
    const witnessBuf = Buffer.from(JSON.stringify(witness, null, 2) + "\n", "utf8");
    fs.writeFileSync(witnessAbs, witnessBuf);
    const witnessSha = sha256(witnessBuf);

    const id = shortHash(["rev", inSha, outSha, witnessSha].join("|"), 12);
    const sourceBytes = Buffer.byteLength(source);
    const resultBytes = Buffer.byteLength(res.text);
    const receipt = {
      schema: "waste-receipt/v0.1",
      id,
      createdAt: new Date().toISOString(),
      operator: "rev",
      source: { path: f.rel, sha256: inSha, bytes: sourceBytes },
      result: { path: witness.result, sha256: outSha, bytes: resultBytes },
      witness: { path: relFromCwd(witnessAbs), sha256: witnessSha, bytes: witnessBuf.length },
      outRoot: witness.outRoot,
      metrics: {
        legibility: {
          before: before.score,
          after: after.score,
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
        legibilityDropped: after.score < before.score,
        witnessCarries: "only the bytes removed or replaced",
      },
    };
    fs.writeFileSync(
      path.join(receiptsDir, `${id}.json`),
      JSON.stringify(receipt, null, 2) + "\n",
      "utf8"
    );

    const steps = groupRevealSteps(witness);
    const comments = witness.edits
      .filter((e) => classifyEditKind(e) === "comment")
      .map((e) => e.inText);

    manifestEntries.push({
      sourcePath: f.rel,
      studentPath: `student/${f.rel}`,
      originalPath: `teacher/originals/${f.rel}`,
      degradedPath: `teacher/waste/${f.rel}`,
      witnessPath: `teacher/waste/${f.rel}.waste.json`,
      receiptPath: `teacher/waste/receipts/${id}.json`,
      receiptId: id,
      legibility: { before: before.score, after: after.score },
      stats: res.stats,
      notes: res.witness.notes,
      steps,
      comments,
    });

    pageItems.push({
      filename: f.rel,
      degradedText: res.text,
      originalText: source,
      witness,
      receipt,
      legibilityBefore: before,
      legibilityAfter: after,
    });
  }

  fs.writeFileSync(
    path.join(studentRoot, "README.md"),
    buildStudentReadmeMarkdown(manifestEntries),
    "utf8"
  );
  fs.writeFileSync(
    path.join(teacherRoot, "ANSWER_KEY.md"),
    buildAnswerKeyMarkdown(manifestEntries),
    "utf8"
  );
  const manifest = {
    schema: "waste-teach-bundle/v0.1",
    createdAt: new Date().toISOString(),
    files: manifestEntries.map(({ comments: _c, ...rest }) => rest),
  };
  fs.writeFileSync(
    path.join(teacherRoot, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  );

  let htmlPath = null;
  if (typeof generateHtml === "function" && pageItems.length) {
    htmlPath = path.join(teacherRoot, "classroom.html");
    fs.writeFileSync(htmlPath, generateHtml(pageItems), "utf8");
  }

  return {
    studentRoot,
    teacherRoot,
    wasteRoot,
    manifest,
    htmlPath,
    entries: manifestEntries,
  };
}
