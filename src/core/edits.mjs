// Minimal reversible edit list: apply(source, edits) -> output, and the inverse.
// An edit replaces input[inStart, inEnd) with outText. The witness only needs
// the replaced original text (inText) plus the output offsets, because every
// byte that was not touched is still present verbatim in the output.

export function applyEdits(input, edits) {
  const sorted = [...edits].sort((a, b) => a.inStart - b.inStart);
  const parts = [];
  let cursor = 0;
  let outLen = 0;
  const applied = [];
  for (const e of sorted) {
    if (e.inStart < cursor) {
      throw new Error("internal: overlapping edits");
    }
    const unchanged = input.slice(cursor, e.inStart);
    parts.push(unchanged);
    outLen += unchanged.length;
    const outStart = outLen;
    parts.push(e.outText);
    outLen += e.outText.length;
    const outEnd = outLen;
    cursor = e.inEnd;
    const rec = {
      outStart,
      outEnd,
      inText: input.slice(e.inStart, e.inEnd),
      outText: e.outText,
      why: e.why,
    };
    if (e.kind !== undefined) rec.kind = e.kind;
    if (e.original !== undefined) rec.original = e.original;
    if (e.mangled !== undefined) rec.mangled = e.mangled;
    applied.push(rec);
  }
  parts.push(input.slice(cursor));
  return { text: parts.join(""), edits: applied };
}

export function restorePartialFromEdits(output, edits, shouldRestore = () => true) {
  const sorted = [...edits].sort((a, b) => a.outStart - b.outStart);
  const parts = [];
  let cursor = 0;
  for (const e of sorted) {
    if (e.outStart < cursor) {
      throw new Error("witness: overlapping edits, cannot restore");
    }
    if (e.outStart < 0 || e.outEnd < e.outStart || e.outEnd > output.length) {
      throw new Error("witness: edit range out of bounds");
    }
    if (typeof e.outText === "string") {
      const actual = output.slice(e.outStart, e.outEnd);
      if (actual !== e.outText) {
        throw new Error(
          `witness: output mismatch at [${e.outStart}, ${e.outEnd}) (file may be tampered)`
        );
      }
    }
    parts.push(output.slice(cursor, e.outStart));
    parts.push(shouldRestore(e) ? e.inText : output.slice(e.outStart, e.outEnd));
    cursor = e.outEnd;
  }
  parts.push(output.slice(cursor));
  return parts.join("");
}

export function restoreFromEdits(output, edits) {
  return restorePartialFromEdits(output, edits, () => true);
}
