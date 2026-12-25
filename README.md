# Lossless Waste

**We never destroy anything. We only waste it.**

`waste` is a toolkit for reversible degradation. It makes a file visibly worse, then hands you back the original byte for byte. Every run leaves a receipt you can check.

Two operators ship in v0.1:

- `waste rev` turns JS/TS source into decompiler-flavoured output: `sub_51fdb`, `arg_1`, `v1`, comments gone. Formatting and behaviour stay. The witness stores only the bytes that were replaced, so `restore` is a text splice, not a re-parse.
- `waste rot` re-encodes an image at lower quality. That loss is real, so the witness keeps the whole original. The ledger ends up bigger than the bytes it "saved".

This isn't another reverse-compression joke. [Evihcra](https://github.com/Henglie/Evihcra) already did that, and [AntiZip](https://github.com/azwosile/AntiZip) is already iterating on it. We went for readability and pixels instead, plus a receipt you can verify.

For the longer story, see [INTRODUCTION.md](INTRODUCTION.md).

## Try it

```bash
git clone https://github.com/Einzbern220/lossless-waste
cd lossless-waste
npm install          # Node >= 20
npm test             # 14 node:test cases
npm run demo         # rev, rot, verify, restore
```

Or call the CLI directly:

```text
$ node bin/waste.mjs rev examples/src/login.js
rev  examples/src/login.js
  -> .waste/examples/src/login.js
  legibility 89 -> 11 (heuristic, v0.1)
  renamed 12 bindings (25 edits), removed 4 comments
  witness 4.5 KiB (source 723 B)
  receipt f440d5d602f7

$ node bin/waste.mjs verify
ok   25da9a0754ce examples/assets/plate.jpg (rot)
ok   f440d5d602f7 examples/src/login.js (rev, legibility 89 -> 11)
2/2 receipts verified

$ node bin/waste.mjs restore .waste/examples/src/login.js
ok restored examples/src/login.js -> .waste/restored/examples/src/login.js (sha256 97e7949d3b39…)
```

### Before

```js
// A small, perfectly ordinary login module.
import { createHash } from "node:crypto";

/**
 * Checks whether the supplied password matches the stored digest.
 * Never store plaintext passwords.
 */
export function verifyPassword(password, salt, digest) {
  // The digest is sha256(salt:password).
  const material = `${salt}:${password}`;
  return createHash("sha256").update(material).digest("hex") === digest;
}

export default function login(user, password, db) {
  // Look up the user first, then verify.
  const { passwordHash, salt } = db.get(user);
  const ok = verifyPassword(password, salt, passwordHash);
  if (!ok) {
    return { user, ok: false, reason: "bad credentials" };
  }
  return { user, ok: true };
}
```

### After

```js
import { createHash as v1 } from "node:crypto";


export function verifyPassword(arg_1, arg_2, arg_3) {
  
  const v2 = `${arg_2}:${arg_1}`;
  return v1("sha256").update(v2).digest("hex") === arg_3;
}

export default function sub_51fdb(arg_4, arg_5, arg_6) {
  
  const { passwordHash: v3, salt: v4 } = arg_6.get(arg_4);
  const v5 = verifyPassword(arg_5, v4, v3);
  if (!v5) {
    return { user: arg_4, ok: false, reason: "bad credentials" };
  }
  return { user: arg_4, ok: true };
}
```

`verifyPassword` keeps its name because it's a named export. The default export doesn't have to. Imports become `createHash as v1`, shorthand destructuring becomes `passwordHash: v3`. Values behave the same, and the restored file has the same sha256 as the original (`97e7949d3b39…`).

The image side:

```text
$ node bin/waste.mjs rot examples/assets/plate.jpg --quality 30
rot  examples/assets/plate.jpg
  -> .waste/examples/assets/plate.jpg
  20.4 KiB -> 4.1 KiB at quality 30
  witness 27.7 KiB (carries the original)
  receipt 25da9a0754ce
```

16 KiB saved, 27.7 KiB spent remembering what it looked like. That's the whole idea.

## Commands

| Command | What it does |
| --- | --- |
| `waste rev <paths...>` | Degrade source trees. Output goes to `.waste/<source path>`. |
| `waste rot <images...>` | One-pass image decay for `.jpg/.jpeg/.png/.webp`. `--quality 1..100`, default 30. |
| `waste restore <degraded...>` | Restore from the `.waste.json` next to the degraded file. Defaults to `.waste/restored/<source>`. |
| `waste reveal <degraded>` | Partially reveal a `rev` file by `--only <cats>`, `--step <n>`, `--symbols <names>`, or `--list`. |
| `waste teach pack <paths...>` | Generate a classroom bundle: `student/` (no spoilers) + `teacher/` (originals, receipts, answer key, `classroom.html`). |
| `waste teach check <file>` | Statically evaluate a student's refactored file (syntax, exported API, legibility, remaining mangled names). |
| `waste teach page <paths...>` | Generate a single-file offline interactive Classroom Lab HTML page. |
| `waste verify [--out ROOT]` | Re-hash everything and replay every restore. |
| `waste receipts [--json]` | List receipts. |
| `waste help` / `waste version` | The usual. |

`-o, --out <dir>` changes the output root (default `.waste`, or `.waste-teach` for `teach pack`), `--quiet` shuts up. If you run an operator again on the same source, the previous receipt moves to `.waste/receipts/archive/` so `verify` doesn't trip over it.

### Teaching workflow

`waste` also doubles as a classroom toolkit for code-reading, refactoring, lexical scope, and AST exercises (details in [spec/teaching.md](spec/teaching.md)):

```bash
# 1. Stepwise reveal on the command line (great for live lectures)
node bin/waste.mjs reveal .waste/examples/src/login.js --list
node bin/waste.mjs reveal .waste/examples/src/login.js --only comments
node bin/waste.mjs reveal .waste/examples/src/login.js --step 3

# 2. Package an assignment into student/ (clean) + teacher/ (key + interactive HTML)
node bin/waste.mjs teach pack examples/src/login.js -o .waste-teach

# 3. Statically check a student's refactored submission (never executes code)
node bin/waste.mjs teach check student-solution.js --bundle .waste-teach

# 4. Generate a standalone offline interactive Classroom Lab page
node bin/waste.mjs teach page examples/src/login.js -o .waste/classroom.html
```

### On disk

```text
.waste/
  <source path>                     degraded copy (original untouched)
  <source path>.waste.json          witness: enough to restore
  receipts/<id>.json                waste receipt
  receipts/archive/                 superseded receipts
  restored/<source path>            default restore target
```

## The deal

Four rules. Full text in [spec/contract.md](spec/contract.md).

1. **It reverses.** `restore(degrade(x)) == x`, byte for byte. The tool checks this in memory before writing anything. If the check fails, nothing is written.
2. **It's a net loss.** Output, witness and receipt together are strictly worse than the input on the axis the operator claims. Witnesses count. No hidden upside.
3. **It doesn't touch your files.** Inputs are never modified. Output lands under a separate root. Restore refuses to overwrite unless you pass `--out`, and refuses to restore if the degraded file no longer matches its receipt.
4. **Operators compose** (not yet). A witness is just another artifact. Degrade it and you get a bigger witness. The more layers you add, the more you owe.

Receipt fields and the verification chain are in [spec/receipt.md](spec/receipt.md). Operator details: [rev](spec/operators/rev.md), [rot](spec/operators/rot.md).

## What's not done yet

- `rev` is L1: rename and strip comments. No `goto LABEL_12`, no state machine. That's L2.
- TypeScript type names stay readable (only value bindings get renamed). Named exports, script globals, JSX-referenced bindings and files with direct `eval()`/`with` are skipped. The witness `notes` tells you how many and why.
- `Function.name` and stack frames change. Value-level behaviour doesn't (there's a differential import test).
- The Legibility Index is a deterministic heuristic, not a real code-quality metric. Formula is in `src/core/legibility.mjs` and the rev spec.
- `rot` is single-pass. No generation counter, no `git checkout` of old versions.
- `rev` only handles UTF-8 text. Paths have to be inside the working directory.

## Related work

- Reverse compression: [Evihcra](https://github.com/Henglie/Evihcra) (bigger archives, no junk padding, 7z-compatible) and [AntiZip](https://github.com/azwosile/AntiZip). Different axis, and they got there first.
- Obfuscators: they optimize for protection and don't promise reversibility. `rev` optimizes for looking decompiled and *must* be reversible. It protects nothing.
- Formatters: make code more readable. `rev` goes the other way and reports how much uglier it got.
- [Squishy](https://github.com/JackDanger/squishy-corpus): a corpus for real compressors. A benchmark for deliberately bad ones (WasteBench) doesn't exist yet.
- [awesome-useless](https://github.com/RockLeeLegacy/awesome-useless): a curated list. This is a runnable tool with a spec and tests.
- April Fools' RFCs: the docs are the joke. Here every spec has an implementation and `node --test` cases behind it.

## Roadmap

- `rev` L2: control-flow flattening (`while (true) switch (state)`), formatting normalization, `--level`.
- `rot` compounding: `--in-place`, generation counter, git history as the witness, SSIM per generation.
- Witness recursion: let `rev` eat `.json` and degrade the ledger itself.
- WasteBench: negative compression ratios, wasted CPU seconds, reversibility as a hard gate.
- `waste bloat`: plug an existing reverse compressor in as a backend, with credit.

## Contributing

New operators are welcome if they meet the contract, ship a spec and tests, and don't modify inputs by default. Please don't submit "optimizations" that make `verify` pass by cheating. Put your waste axis in the issue title.

## License

[MIT](LICENSE)
