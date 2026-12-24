import path from "node:path";
import sharp from "sharp";

export const ROT_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

// rot: make an image visibly worse in one deterministic pass. The witness
// keeps the forensic original, because unlike rev, rot throws real
// information away. The ledger carries the photo.
export async function rotBuffer(buffer, filename, { quality = 30 } = {}) {
  const ext = path.extname(filename).toLowerCase();
  const q = Math.max(1, Math.min(100, Math.floor(quality)));
  const img = sharp(buffer, { failOn: "none" });
  if (ext === ".png") {
    return await img
      .png({ palette: true, quality: q, compressionLevel: 9, effort: 10 })
      .toBuffer();
  }
  if (ext === ".webp") {
    return await img.webp({ quality: q }).toBuffer();
  }
  return await img.jpeg({ quality: q, mozjpeg: true }).toBuffer();
}

export function restoreRot(witness) {
  if (witness.operator !== "rot" || typeof witness.originalBase64 !== "string") {
    throw new Error("not a rot witness");
  }
  return Buffer.from(witness.originalBase64, "base64");
}
