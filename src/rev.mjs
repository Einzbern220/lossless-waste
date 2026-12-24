import { parse } from "@babel/parser";
import traverse from "@babel/traverse";
import { sha256 } from "./core/hash.mjs";
import { applyEdits, restoreFromEdits } from "./core/edits.mjs";

export const REV_EXTENSIONS = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx"];

const MANGLED = /^(?:v|arg|cls|sub)_?[0-9a-f]+$/i;

export function isReadableName(name) {
  return name.length >= 4 && !MANGLED.test(name) && !/^_+$/.test(name);
}

export function parseSource(source, filename) {
  let text = source;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const isTsx = /\.tsx$/i.test(filename);
  const isTs = /\.ts$/i.test(filename) || isTsx;
  const plugins = [];
  if (isTs) plugins.push("typescript");
  if (!isTs || isTsx) plugins.push("jsx");
  return parse(text, {
    sourceType: "unambiguous",
    plugins,
    allowReturnOutsideFunction: false,
    allowAwaitOutsideFunction: false,
    attachComment: true,
    errorRecovery: false,
  });
}

function isNamedExported(binding) {
  // `export { x }` / `export { x as y }`: the binding is referenced from an
  // export specifier. (Its output name may differ, but keeping the whole
  // binding untouched is the conservative choice.)
  for (const ref of binding.referencePaths) {
    const pr = ref.parentPath;
    if (pr && pr.isExportSpecifier()) return true;
  }
  const bp = binding.path;
  if (!bp) return false;
  // `export function foo()` / `export class Foo {}`
  if (bp.isFunctionDeclaration() || bp.isClassDeclaration()) {
    const parent = bp.parentPath;
    return Boolean(
      parent &&
        parent.isExportNamedDeclaration() &&
        parent.node.declaration === bp.node
    );
  }
  // `export const foo = 1` (binding.path is the declarator, or its id)
  let declarator = null;
  if (bp.isVariableDeclarator()) declarator = bp;
  else if (bp.isIdentifier() && bp.parentPath?.isVariableDeclarator()) {
    declarator = bp.parentPath;
  }
  if (declarator) {
    const decl = declarator.parentPath; // VariableDeclaration
    const parent = decl?.parentPath;
    return Boolean(
      parent &&
        parent.isExportNamedDeclaration() &&
        parent.node.declaration === decl?.node
    );
  }
  return false;
}

function replacementFor(p, newName) {
  const node = p.node;
  const parent = p.parentPath;

  if (parent?.isObjectProperty?.() && parent.node.shorthand) {
    if (parent.node.value === node || parent.node.key === node) {
      return { outText: `${node.name}: ${newName}`, why: "rename-shorthand" };
    }
  }
  if (
    parent?.isAssignmentPattern?.() &&
    parent.node.left === node &&
    parent.parentPath?.isObjectProperty?.() &&
    parent.parentPath.node.shorthand
  ) {
    return { outText: `${node.name}: ${newName}`, why: "rename-shorthand" };
  }
  if (parent?.isImportSpecifier?.() && parent.node.local === node) {
    const imported = parent.node.imported;
    if (imported && imported.type === "Identifier" && imported.start === node.start) {
      return { outText: `${node.name} as ${newName}`, why: "rename-import" };
    }
  }
  if (parent?.isExportSpecifier?.() && parent.node.local === node) {
    const exported = parent.node.exported;
    if (exported && exported.type === "Identifier" && exported.start === node.start) {
      return { outText: `${newName} as ${node.name}`, why: "rename-export" };
    }
  }
  return { outText: newName, why: "rename" };
}

// The rev operator: keeps every byte it does not delete. Comments are stripped
// and bindings are renamed to reverse-engineering-flavoured identifiers.
// Formatting, strings, operators and semantics (apart from Function.name and
// stack frames) are untouched, so the witness only stores what was removed.
export function revSource(source, filename = "input.js") {
  const bom = source.charCodeAt(0) === 0xfeff;
  const text = bom ? source.slice(1) : source;
  const ast = parseSource(text, filename);
  const isScript = ast.program.sourceType === "script";

  const avoid = new Set();
  const occurrences = new Map();
  const jsxBindings = new Set();
  const seenNodes = new Set();
  let programScope = null;
  let directEval = false;
  let hasWith = false;

  traverse(ast, {
    Program(p) {
      programScope = p.scope;
    },
    Identifier(p) {
      const node = p.node;
      avoid.add(node.name);
      if (!p.isReferencedIdentifier() && !p.isBindingIdentifier()) return;
      const binding = p.scope.getBinding(node.name);
      if (!binding) return;
      if (seenNodes.has(node)) return;
      seenNodes.add(node);
      if (!occurrences.has(binding)) occurrences.set(binding, []);
      occurrences.get(binding).push({ node, path: p });
    },
    JSXIdentifier(p) {
      const binding = p.scope.getBinding(p.node.name);
      if (binding) jsxBindings.add(binding);
    },
    CallExpression(p) {
      if (
        p.node.callee.type === "Identifier" &&
        p.node.callee.name === "eval"
      ) {
        directEval = true;
      }
    },
    WithStatement() {
      hasWith = true;
    },
  });

  const edits = [];
  const notes = [];

  // Strip comments. A block comment becomes one space so that adjacent
  // tokens never fuse together; a line comment simply disappears.
  for (const comment of ast.comments ?? []) {
    edits.push({
      inStart: comment.start,
      inEnd: comment.end,
      outText: comment.type === "CommentBlock" ? " " : "",
      why: "comment",
    });
  }

  const skipRenames = directEval || hasWith;
  if (directEval) notes.push("renames skipped: direct eval() present");
  if (hasWith) notes.push("renames skipped: with statement present");

  let varCounter = 0;
  let argCounter = 0;
  const taken = new Set(avoid);

  const freshVar = () => {
    while (taken.has(`v${++varCounter}`)) {
      /* keep looking */
    }
    const name = `v${varCounter}`;
    taken.add(name);
    return name;
  };
  const freshArg = () => {
    while (taken.has(`arg_${++argCounter}`)) {
      /* keep looking */
    }
    const name = `arg_${argCounter}`;
    taken.add(name);
    return name;
  };
  const freshAddress = (prefix, seed) => {
    const h = sha256(`${filename}:${seed}`);
    for (let len = 5; len <= h.length; len++) {
      const name = `${prefix}_${h.slice(0, len)}`;
      if (!taken.has(name)) {
        taken.add(name);
        return name;
      }
    }
    throw new Error("could not allocate a fresh address-style name");
  };

  let renamedBindings = 0;
  let renameOps = 0;
  const skipped = [];

  for (const [binding, occs] of occurrences) {
    if (skipRenames) {
      skipped.push({ name: binding.identifier?.name, reason: "eval/with" });
      continue;
    }
    const original = binding.identifier?.name ?? occs[0].node.name;
    if (original === "arguments" || original === "eval") continue;
    if (jsxBindings.has(binding)) {
      skipped.push({ name: original, reason: "referenced in JSX" });
      continue;
    }
    if (isNamedExported(binding)) {
      skipped.push({ name: original, reason: "named export (API preserved)" });
      continue;
    }
    if (isScript && binding.scope === programScope) {
      skipped.push({ name: original, reason: "top-level script global" });
      continue;
    }

    const bindingPath = binding.path;
    let newName;
    if (bindingPath?.isFunctionDeclaration?.() || bindingPath?.isFunctionExpression?.()) {
      newName = freshAddress("sub", `${original}:${binding.identifier?.start ?? 0}`);
    } else if (bindingPath?.isClassDeclaration?.() || bindingPath?.isClassExpression?.()) {
      newName = freshAddress("cls", `${original}:${binding.identifier?.start ?? 0}`);
    } else if (binding.kind === "param") {
      newName = freshArg();
    } else {
      newName = freshVar();
    }

    for (const occ of occs) {
      if (edits.some((e) => e.inStart === occ.node.start && e.inEnd === occ.node.end)) {
        continue;
      }
      const rep = replacementFor(occ.path, newName);
      edits.push({
        inStart: occ.node.start,
        inEnd: occ.node.end,
        outText: rep.outText,
        why: rep.why,
      });
      renameOps++;
    }
    renamedBindings++;
  }

  if (skipped.length) {
    const counts = {};
    for (const s of skipped) counts[s.reason] = (counts[s.reason] ?? 0) + 1;
    for (const [reason, n] of Object.entries(counts)) {
      notes.push(`renames skipped (${n}): ${reason}`);
    }
  }

  const out = applyEdits(text, edits);
  const restored = restoreFromEdits(out.text, out.edits);
  if (restored !== text) {
    throw new Error("internal: rev transform is not reversible on this input");
  }

  return {
    text: (bom ? "\uFEFF" : "") + out.text,
    witness: {
      schema: "waste-witness/v0.1",
      operator: "rev",
      bom,
      edits: out.edits,
      stats: {
        renamedBindings,
        renameOps,
        commentsRemoved: (ast.comments ?? []).length,
      },
      notes,
    },
    stats: {
      renamedBindings,
      renameOps,
      commentsRemoved: (ast.comments ?? []).length,
      skippedBindings: skipped.length,
    },
  };
}

export function restoreRevision(outputText, witness) {
  let t = outputText;
  let bom = false;
  if (witness.bom) {
    if (t.charCodeAt(0) !== 0xfeff) {
      throw new Error("witness says the output had a BOM, but it does not");
    }
    t = t.slice(1);
    bom = true;
  }
  return (bom ? "\uFEFF" : "") + restoreFromEdits(t, witness.edits);
}
