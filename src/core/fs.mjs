import fs from "node:fs";
import path from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", ".waste", "dist", "coverage"]);

// Resolve CLI inputs (files or directories) into cwd-relative file entries.
export function walkInputs(inputs, extensions, cwd = process.cwd()) {
  const exts = new Set(extensions.map((e) => e.toLowerCase()));
  const out = [];
  const seen = new Set();

  const add = (abs) => {
    if (seen.has(abs)) return;
    const st = fs.statSync(abs);
    if (!st.isFile()) return;
    const rel = path.relative(cwd, abs);
    if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`refusing path outside working directory: ${abs}`);
    }
    const ext = path.extname(abs).toLowerCase();
    if (!exts.has(ext)) return;
    if (abs.toLowerCase().endsWith(".d.ts")) return;
    seen.add(abs);
    out.push({ abs, rel: rel.split(path.sep).join("/") });
  };

  const visit = (p) => {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const name of fs.readdirSync(p).sort()) {
        if (SKIP_DIRS.has(name)) continue;
        if (name.startsWith(".")) continue;
        visit(path.join(p, name));
      }
    } else if (st.isFile()) {
      add(p);
    }
  };

  for (const i of inputs) {
    const abs = path.resolve(cwd, i);
    if (!fs.existsSync(abs)) throw new Error(`no such path: ${i}`);
    visit(abs);
  }
  return out;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function toPosixRelative(cwd, abs) {
  return path.relative(cwd, abs).split(path.sep).join("/");
}
