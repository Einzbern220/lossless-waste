// Minimal reversible edit list: apply(source, edits) -> output, and the inverse.
// An edit replaces input[inStart, inEnd) with outText. The witness only needs
// the replaced original text (inText) plus the output offsets, because every
// byte that was not touched is still present verbatim in the output.

export function applyEdits(input, edits) {
  const sorted = [...edits].sort((a, b) => a.inStart - b.inStart);
  let out = "";
  let cursor = 0;
  const applied = [];
  for (const e of sorted) {
    if (e.inStart < cursor) {
      throw new Error("internal: overlapping edits");
    }
    out += input.slice(cursor, e.inStart);
    const outStart = out.length;
    out += e.outText;
    const outEnd = out.length;
    cursor = e.inEnd;
    applied.push({
      outStart,
      outEnd,
      inText: input.slice(e.inStart, e.inEnd),
      outText: e.outText,
      why: e.why,
    });
  }
  out += input.slice(cursor);
  return { text: out, edits: applied };
}

export function restoreFromEdits(output, edits) {
  const sorted = [...edits].sort((a, b) => a.outStart - b.outStart);
  let res = "";
  let cursor = 0;
  for (const e of sorted) {
    if (e.outStart < cursor) {
      throw new Error("witness: overlapping edits, cannot restore");
    }
    res += output.slice(cursor, e.outStart);
    res += e.inText;
    cursor = e.outEnd;
  }
  res += output.slice(cursor);
  return res;
}
