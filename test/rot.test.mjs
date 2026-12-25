import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { rotBuffer, restoreRot } from "../src/rot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, "..", "bin", "waste.mjs");

function run(cwd, ...args) {
  return spawnSync(process.execPath, [bin, ...args], { cwd, encoding: "utf8" });
}

async function sampleJpeg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#102040"/><stop offset="100%" stop-color="#e08050"/>
    </linearGradient></defs>
    <rect width="320" height="200" fill="url(#g)"/>
    <circle cx="240" cy="80" r="30" fill="#ffd080"/>
  </svg>`;
  return await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();
}

test("rot changes bytes and keeps the original in the witness", async () => {
  const original = await sampleJpeg();
  const degraded = await rotBuffer(original, "a.jpg", { quality: 10 });
  assert.notDeepEqual(degraded, original);
  const witness = {
    operator: "rot",
    originalBase64: original.toString("base64"),
  };
  assert.ok(restoreRot(witness).equals(original));
});

test("rot -> verify -> restore end to end", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waste-rot-"));
  fs.mkdirSync(path.join(dir, "assets"));
  const original = await sampleJpeg();
  fs.writeFileSync(path.join(dir, "assets", "a.jpg"), original);

  let r = run(dir, "rot", "assets/a.jpg", "--quality", "10");
  assert.equal(r.status, 0, r.stderr);
  const degraded = fs.readFileSync(path.join(dir, ".waste", "assets", "a.jpg"));
  assert.notDeepEqual(degraded, original);

  r = run(dir, "verify");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1\/1 receipts verified/);

  r = run(dir, "restore", ".waste/assets/a.jpg");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(
    fs.readFileSync(path.join(dir, ".waste", "restored", "assets", "a.jpg")).equals(original)
  );

  // Tampering the degraded image must cause restore to refuse
  fs.writeFileSync(path.join(dir, ".waste", "assets", "a.jpg"), Buffer.from("corrupted"));
  r = run(dir, "restore", ".waste/assets/a.jpg");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not match witness/i);

  fs.rmSync(dir, { recursive: true, force: true });
});
