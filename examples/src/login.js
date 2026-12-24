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
