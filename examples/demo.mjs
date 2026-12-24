// Reproduces the whole demo: rev, rot, verify, restore.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "bin", "waste.mjs");

const steps = [
  ["rev", "examples/src/login.js"],
  ["rot", "examples/assets/plate.jpg"],
  ["verify"],
  ["restore", ".waste/examples/src/login.js"],
  ["restore", ".waste/examples/assets/plate.jpg"],
];

for (const [cmd, ...args] of steps) {
  console.log(`\n$ waste ${cmd} ${args.join(" ")}`.trimEnd());
  const r = spawnSync(process.execPath, [bin, cmd, ...args], {
    cwd: root,
    stdio: "inherit",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log("\nwaste complete. Nothing was destroyed.");
