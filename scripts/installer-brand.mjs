// NSIS branding derived from the existing logo; no separate artwork source.
import sharp from 'sharp';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const output = new URL('../src-tauri/installer/', import.meta.url);
const previews = new URL('../test-results/', import.meta.url);
await fs.mkdir(output, { recursive: true });
await fs.mkdir(previews, { recursive: true });

// NSIS expects uncompressed Windows bitmaps. Write opaque 24-bit BGR rows,
// bottom-up, with each row padded to a multiple of four bytes.
async function bitmap(name, artwork) {
  const { data, info } = await sharp(artwork)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const stride = (info.width * 3 + 3) & ~3;
  const bytes = Buffer.alloc(54 + stride * info.height);
  bytes.write('BM');
  bytes.writeUInt32LE(bytes.length, 2);
  bytes.writeUInt32LE(54, 10);
  bytes.writeUInt32LE(40, 14);
  bytes.writeInt32LE(info.width, 18);
  bytes.writeInt32LE(info.height, 22);
  bytes.writeUInt16LE(1, 26);
  bytes.writeUInt16LE(24, 28);
  bytes.writeUInt32LE(stride * info.height, 34);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const source = (y * info.width + x) * 3;
      const target = 54 + (info.height - 1 - y) * stride + x * 3;
      bytes[target] = data[source + 2];
      bytes[target + 1] = data[source + 1];
      bytes[target + 2] = data[source];
    }
  }
  await fs.writeFile(new URL(`${name}.bmp`, output), bytes);
  await sharp(artwork)
    .png()
    .toFile(fileURLToPath(new URL(`installer-${name}.png`, previews)));
}

const logo = await sharp(
  fileURLToPath(new URL('../public/brand/gitkitten-logo.png', import.meta.url)),
)
  .trim()
  .resize(132, 132, { fit: 'contain', background: '#00000000' })
  .png()
  .toBuffer();
const sidebar = await sharp(
  Buffer.from(`<svg width="164" height="314" xmlns="http://www.w3.org/2000/svg">
  <rect width="164" height="314" fill="#11151d"/>
  <path d="M32 314V258Q32 242 48 242H112Q132 242 132 222V204" fill="none" stroke="#42365f" stroke-width="2"/>
  <path d="M32 286L65 253V218" fill="none" stroke="#ad98ff" stroke-width="2"/>
  <g fill="#11151d" stroke="#ad98ff" stroke-width="2"><circle cx="32" cy="286" r="4"/><circle cx="65" cy="218" r="4"/><circle cx="132" cy="204" r="4"/></g>
  <text x="82" y="174" text-anchor="middle" fill="#e6edf5" font-family="Segoe UI, Arial, sans-serif" font-size="25" font-weight="600">GitKitten</text>
  <g fill="#aab3c2" font-family="Segoe UI, Arial, sans-serif" font-size="11" text-anchor="middle">
    <text x="82" y="193">Your repositories,</text><text x="82" y="208">clearly connected.</text>
  </g>
  <rect width="164" height="3" fill="#ad98ff"/>
</svg>`),
)
  .composite([{ input: logo, left: 16, top: 22 }])
  .png()
  .toBuffer();
await bitmap('sidebar', sidebar);

const wordmark = await sharp(
  fileURLToPath(new URL('../public/brand/gitkitten-wordmark-light.png', import.meta.url)),
)
  .trim()
  .resize(138, 43, { fit: 'inside' })
  .png()
  .toBuffer();
const header = await sharp({
  create: { width: 150, height: 57, channels: 3, background: '#ffffff' },
})
  .composite([{ input: wordmark, gravity: 'centre' }])
  .png()
  .toBuffer();
await bitmap('header', header);
