import { createHash } from "node:crypto";

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function shortHash(data, length = 12) {
  return sha256(data).slice(0, length);
}
