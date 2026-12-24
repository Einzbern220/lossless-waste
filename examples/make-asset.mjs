// Regenerates examples/assets/plate.jpg deterministically (a stand-in "photo").
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = path.dirname(fileURLToPath(import.meta.url));

let dots = "";
for (let i = 0; i < 160; i++) {
  const x = (i * 97) % 640;
  const y = 30 + ((i * 53) % 250);
  const r = 0.6 + (i % 4) * 0.5;
  dots += `<circle cx="${x}" cy="${y}" r="${r}" fill="rgba(255,240,220,${(0.05 + (i % 5) * 0.02).toFixed(2)})"/>`;
}

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="640" height="400" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b1d3a"/>
      <stop offset="55%" stop-color="#5b3a72"/>
      <stop offset="78%" stop-color="#e0715f"/>
      <stop offset="100%" stop-color="#f2b880"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1b2b4a"/>
      <stop offset="100%" stop-color="#0a1224"/>
    </linearGradient>
    <linearGradient id="hill2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0d1a33"/>
      <stop offset="100%" stop-color="#050a16"/>
    </linearGradient>
  </defs>
  <rect width="640" height="400" fill="url(#sky)"/>
  ${dots}
  <circle cx="470" cy="215" r="58" fill="#ffd7a1" opacity="0.95"/>
  <circle cx="470" cy="215" r="90" fill="#ffd7a1" opacity="0.12"/>
  <path d="M0 300 Q120 230 250 285 T520 270 T640 300 L640 400 L0 400 Z" fill="url(#hill1)"/>
  <path d="M0 345 Q160 290 330 330 T640 320 L640 400 L0 400 Z" fill="url(#hill2)"/>
  <g fill="#ffd27a" opacity="0.9">
    <rect x="96" y="322" width="5" height="7"/>
    <rect x="112" y="326" width="5" height="7"/>
    <rect x="312" y="336" width="5" height="7"/>
    <rect x="332" y="330" width="5" height="7"/>
    <rect x="540" y="332" width="5" height="7"/>
  </g>
  <text x="32" y="48" font-family="Segoe UI, Arial, sans-serif" font-size="22" letter-spacing="3" fill="#ffe9d2" opacity="0.92">LOSSLESS WASTE</text>
  <text x="33" y="70" font-family="Segoe UI, Arial, sans-serif" font-size="11" letter-spacing="1" fill="#ffd9bd" opacity="0.7">a plate, before the rot</text>
</svg>`;

const out = path.join(here, "assets", "plate.jpg");
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toFile(out);
const st = fs.statSync(out);
console.log(`wrote ${path.relative(process.cwd(), out)} (${st.size} bytes)`);
