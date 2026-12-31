/**
 * Regenerates every brand icon from the one master mark below (a G wearing
 * headphones, on a dark tile): public/icon.svg, favicon.ico (16/32/48 px), the 192 and
 * 512 px PNGs, the maskable 512 px PNG for Android, and the 180 px iOS touch
 * icon. Edit ART and SMALL_ART, run this (src/components/BrandMark.tsx repeats ART), commit the output.
 *
 * Google crops favicons to a circle and wants a multiple of 48 px, so the art
 * stays inside the circle and favicon.ico includes a 48 px image.
 *
 * Usage:
 *   node scripts/generate-brand-icons.mjs
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";

const LIME = "#d4ff3f";
const INK = "#0b0b0c";
const PAPER = "#f2f0ea";
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");

/** The mark on a 32x32 grid: a G (Big Shoulders 800, as an outline) wearing headphones. */
const ART = [
  `<path d="M6.9 15.2V12.2A7 7 0 0 1 13.9 5.2H18.1A7 7 0 0 1 25.1 12.2V15.2" fill="none" stroke="${PAPER}" stroke-width="2.4"/>`,
  `<path d="M8.4 16V28H6A2.4 2.4 0 0 1 3.6 25.6V18.4A2.4 2.4 0 0 1 6 16ZM23.6 16V28H26A2.4 2.4 0 0 0 28.4 25.6V18.4A2.4 2.4 0 0 0 26 16Z" fill="${LIME}"/>`,
  `<path d="M16.06 28.19Q14.64 28.19 13.78 27.8Q12.92 27.42 12.52 26.59Q12.13 25.75 12.08 24.38Q12.05 23.46 12.03 22.34Q12.02 21.22 12.02 20.05Q12.02 18.87 12.03 17.76Q12.05 16.65 12.08 15.76Q12.13 14.32 12.54 13.46Q12.96 12.59 13.81 12.2Q14.66 11.81 16.06 11.81Q18.04 11.81 18.95 12.69Q19.87 13.57 19.98 15.61Q20.01 16.11 20.01 16.77Q20.01 17.42 19.98 17.93L17.23 17.93Q17.26 17.33 17.26 16.51Q17.26 15.69 17.23 15.1Q17.2 14.59 16.9 14.32Q16.6 14.05 16.06 14.05Q15.46 14.05 15.15 14.32Q14.85 14.59 14.83 15.1Q14.77 16.21 14.74 17.45Q14.72 18.7 14.72 19.99Q14.72 21.28 14.74 22.52Q14.77 23.77 14.83 24.88Q14.85 25.4 15.15 25.68Q15.46 25.95 16.06 25.95Q16.64 25.95 16.99 25.68Q17.34 25.4 17.37 24.88Q17.39 24.61 17.39 24.2Q17.4 23.8 17.39 23.4Q17.39 23 17.37 22.73L16.23 22.73L16.23 20.35L20.05 20.35Q20.09 21.23 20.08 22.31Q20.07 23.39 20.03 24.38Q19.93 26.42 19.01 27.3Q18.09 28.19 16.06 28.19Z" fill="${PAPER}"/>`,
].join("");

/** The same mark redrawn for 16 px: every edge sits on a whole pixel (2 units), so nothing blurs. */
const SMALL_ART = [
  `<path d="M7 16V12A7 7 0 0 1 14 5H18A7 7 0 0 1 25 12V16" fill="none" stroke="${PAPER}" stroke-width="2"/>`,
  `<path d="M8 16V28H5.5A1.5 1.5 0 0 1 4 26.5V17.5A1.5 1.5 0 0 1 5.5 16ZM24 16V28H26.5A1.5 1.5 0 0 0 28 26.5V17.5A1.5 1.5 0 0 0 26.5 16Z" fill="${LIME}"/>`,
  `<path d="M12 12h8v2h-8ZM10 14h4v2h-4ZM18 14h4v2h-4ZM10 16h4v4h-4ZM10 20h4v2h-4ZM16 20h6v2h-6ZM10 22h4v4h-4ZM18 22h4v4h-4ZM12 26h8v2h-8Z" fill="${PAPER}" shape-rendering="crispEdges"/>`,
].join("");

function wrapSvg(inner, attributes = `width="32" height="32" `) {
  return `<svg ${attributes}viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><rect width="32" height="32" fill="${INK}"/>${inner}</svg>`;
}

/** The mark, optionally shrunk toward the centre so a maskable icon's art stays inside the platform's safe zone. */
function markSvg(scale = 1) {
  const offset = 16 * (1 - scale);
  return wrapSvg(`<g transform="translate(${offset} ${offset}) scale(${scale})">${ART}</g>`);
}

/**
 * icon.svg holds both drawings and shows the small one in a 16 px browser tab. It has no
 * width or height, so the media query sees the size it is really drawn at.
 */
function adaptiveSvg() {
  const style = `<style>.s{display:none}@media (max-width:${SMALL_ART_MAX_PX}px){.s{display:inline}.l{display:none}}</style>`;
  return wrapSvg(`${style}<g class="l">${ART}</g><g class="s">${SMALL_ART}</g>`, "");
}

const SMALL_ART_MAX_PX = 20;
const MASKABLE_ART_SCALE = 0.72;
const ICO_SIZES = [16, 32, 48];
const ICO_HEADER_BYTES = 6;
const ICO_ENTRY_BYTES = 16;

function renderPng(svg, size) {
  // High density so small sizes are drawn from the vector, not scaled down from 32 px.
  return sharp(Buffer.from(svg), { density: (72 * size * 4) / 32 }).resize(size, size).png().toBuffer();
}

/** An .ico holding PNG images (supported by every current browser). */
function buildIco(images) {
  const header = Buffer.alloc(ICO_HEADER_BYTES);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  let offset = ICO_HEADER_BYTES + ICO_ENTRY_BYTES * images.length;
  const entries = images.map(({ size, data }) => {
    const entry = Buffer.alloc(ICO_ENTRY_BYTES);
    entry.writeUInt8(size, 0);
    entry.writeUInt8(size, 1);
    entry.writeUInt16LE(1, 4); // colour planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  return Buffer.concat([header, ...entries, ...images.map(({ data }) => data)]);
}

async function main() {
  const svg = markSvg();
  const out = (name) => path.join(PUBLIC_DIR, name);

  await writeFile(out("icon.svg"), adaptiveSvg() + "\n");
  await writeFile(out("icon-192.png"), await renderPng(svg, 192));
  await writeFile(out("icon-512.png"), await renderPng(svg, 512));
  await writeFile(out("apple-touch-icon.png"), await renderPng(svg, 180));
  await writeFile(out("icon-maskable-512.png"), await renderPng(markSvg(MASKABLE_ART_SCALE), 512));

  const icoImages = await Promise.all(ICO_SIZES.map(async (size) => ({ size, data: await renderPng(size <= SMALL_ART_MAX_PX ? wrapSvg(SMALL_ART) : svg, size) })));
  await writeFile(out("favicon.ico"), buildIco(icoImages));

  console.log("Wrote icon.svg, favicon.ico, icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
