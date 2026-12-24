import traverse from "@babel/traverse";
import { parseSource, isReadableName } from "../rev.mjs";

// Legibility Index v0.1 — a deliberately crude, deterministic heuristic so
// that "it got uglier" is reproducible rather than a vibe. It is NOT a
// scientific code-quality metric and the spec says so out loud.
//   score = 100 * (0.65 * readable-name ratio
//                + 0.25 * comment density component
//                + 0.10 * mean identifier length component)
// readable name := length >= 4 and not matching v1 / arg_1 / sub_4f2a1 / cls_…
const round = (n, d = 2) => Number(n.toFixed(d));

export function legibility(source, filename = "input.js") {
  let text = source;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const ast = parseSource(text, filename);

  let commentChars = 0;
  for (const c of ast.comments ?? []) commentChars += c.end - c.start;

  const names = [];
  traverse(ast, {
    Identifier(p) {
      if (p.isReferencedIdentifier() || p.isBindingIdentifier()) {
        names.push(p.node.name);
      }
    },
  });

  const codeChars = text.replace(/\s+/g, "").length;
  const commentDensity = commentChars / Math.max(1, codeChars);
  const total = names.length;
  const readable = names.filter(isReadableName).length;
  const avgLen = total
    ? names.reduce((sum, n) => sum + n.length, 0) / total
    : 0;

  const nameComponent = total ? readable / total : 0;
  const commentComponent = Math.min(1, commentDensity / 0.03);
  const lenComponent = Math.min(1, avgLen / 8);
  const score = Math.round(
    100 * (0.65 * nameComponent + 0.25 * commentComponent + 0.1 * lenComponent)
  );

  return {
    score,
    identifiers: total,
    readableIdentifiers: readable,
    commentChars,
    commentDensity: round(commentDensity, 4),
    meanIdentifierLength: round(avgLen),
  };
}
