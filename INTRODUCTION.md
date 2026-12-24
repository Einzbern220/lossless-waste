# Introduction

**We never destroy anything. We only waste it.**

`waste` is a small toolkit that makes things worse on purpose and can always put them back. Reversible degradation, with a receipt for every run. It doesn't compress anything, it doesn't protect anything, and it won't delete your files. The only thing it's serious about is waste.

## Why this exists

The classic useless-tech bit is reverse compression: an archiver whose output is bigger than its input, yet still extracts cleanly. Good bit. But [Evihcra](https://github.com/Henglie/Evihcra) already shipped it in November 2026, and [AntiZip](https://github.com/azwosile/AntiZip) is already adding more tricks to the same axis. Another "compression" that inflates files would just look like a copy.

So we changed the axis. Not volume. Contract.

Most useless tech is a one-liner. You laugh, you close the tab. Nothing to check afterwards. Is it really reversible? Is it really useless? How much did it waste, and who can prove it? If those questions have answers, the one-liner becomes a small complete thing. That's the bet here.

Three answers:

- **Reversible degradation.** Make the result obviously worse, guarantee byte-exact restoration.
- **Net waste.** Output plus witness plus receipt must come out strictly worse on the axis the operator claims.
- **Waste receipts.** Every run records hashes, metrics and a contract check that can be replayed.

The funny part is that information doesn't go away. Whatever readability or fidelity you throw out comes back as ledger entries. The ledger doesn't make anything better. It just makes the waste impossible to deny.

## What it does

Two operators.

### `waste rev`

Renames every binding it can (`v1`, `arg_1`, `sub_51fdb`), strips comments, leaves formatting and semantics alone. Named exports and script globals stay readable on purpose; the witness records what was skipped in `notes`. The witness only holds the replaced bytes, so restoring is a splice of the edit table, not a re-parse.

```js
// before
export default function login(user, password, db) {
  const { passwordHash, salt } = db.get(user);   // look the user up first
  ...
}

// after
export default function sub_51fdb(arg_4, arg_5, arg_6) {
  const { passwordHash: v3, salt: v4 } = arg_6.get(arg_4);
  ...
}
```

### `waste rot`

Re-encodes an image at a lower quality (default 30). Quality drops, size drops. Since the loss is real, the witness keeps the whole original as base64. The ledger is bigger than the image it saved, which makes it the bluntest possible demonstration of rule 2.

### Receipts

Each run writes `.waste/receipts/<id>.json` with hashes and sizes for input, output and witness, a metric or two (legibility, for example: 89 → 11), and the result of the contract self-check. `waste verify` re-hashes everything and replays every restore. Change any file in the chain and it fails.

```
receipt.result.sha256  == sha256(degraded)
receipt.witness.sha256 == sha256(witness)
receipt.source.sha256  == sha256(restore(degraded, witness))
```

## What it isn't

- **Not a compressor.** The size axis is taken. Volume is a pluggable backend slot at best.
- **Not an obfuscator.** Obfuscators aim at protection and aren't reversible. `rev` aims at a look and must be reversible, with receipts and zero security value.
- **Not a prank.** Inputs are never modified. Restore goes to `.waste/restored/` by default. No zip-bomb payloads.
- **Not a benchmark.** WasteBench is on the roadmap, waiting for more operators.
- **Not an April Fools' RFC.** Every spec has an implementation and 14 passing `node --test` cases behind it.

## Running it

```bash
git clone https://github.com/Einzbern220/lossless-waste
cd lossless-waste
npm install                 # Node >= 20
npm test                    # reversibility, semantics, CLI, tamper checks
npm run demo                # rev -> rot -> verify -> restore

node bin/waste.mjs rev examples/src/login.js
node bin/waste.mjs rot examples/assets/plate.jpg --quality 30
node bin/waste.mjs verify
node bin/waste.mjs restore .waste/examples/src/login.js
```

Commands and file layout live in [README.md](README.md). The contract is [spec/contract.md](spec/contract.md); operator details are in [rev.md](spec/operators/rev.md) and [rot.md](spec/operators/rot.md).

## Where it stands

v0.1 runs and verifies, but it doesn't look like IDA yet:

- `rev` is L1. No `goto LABEL_12`, no state machine.
- TypeScript type names are left alone. Named exports, JSX bindings and some edge cases are skipped on purpose.
- `rot` is one pass. No generation counter, no git-history witness.

Next, roughly in order:

1. `rev` L2: control-flow flattening and formatting normalization.
2. `rot` compounding: `--in-place`, generation counter, git history as witness.
3. Witness recursion: degrade the ledger itself.
4. WasteBench: a benchmark and leaderboard for deliberately bad algorithms.
5. `waste bloat`: accept Evihcra-style reverse compressors as backends.

## One more thing

Useless tech usually gets treated as a joke. This project treats it as engineering: rules, tests, receipts, honest limits. It solves no real problem. But every non-solution has evidence attached.

If you have an idea for making something worse, open an issue. Bring your waste axis. Just know the rule: **it has to reverse.**
