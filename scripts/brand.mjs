// Deterministic packaging derivatives. The AI-created source remains untouched.
import sharp from 'sharp';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const directory = new URL('../public/brand/', import.meta.url);
const source = new URL('gitkitten-logo.png', directory);
const appIcon = new URL('gitkitten-app-icon.png', directory);
const macIcon = new URL('gitkitten-macos-icon.png', directory);

// Windows/Linux use the full-size transparent mark. Only macOS gets a badge.
const iconSize = 1024;
await sharp(fileURLToPath(source))
  .trim()
  .resize(iconSize, iconSize, { fit: 'contain', background: '#00000000' })
  .png()
  .toFile(fileURLToPath(appIcon));

const artworkSize = 896;
const artwork = await sharp(fileURLToPath(source))
  .trim()
  .resize(artworkSize, artworkSize, {
    fit: 'contain',
    background: '#00000000',
  })
  .png()
  .toBuffer();
await sharp(fileURLToPath(new URL('gitkitten-icon-background.svg', directory)))
  .composite([
    { input: artwork, left: (iconSize - artworkSize) / 2, top: (iconSize - artworkSize) / 2 },
  ])
  .png()
  .toFile(fileURLToPath(macIcon));

const logo = await sharp(fileURLToPath(source)).resize(240, 240).png().toBuffer();
const label = Buffer.from(
  `<svg width="760" height="260" xmlns="http://www.w3.org/2000/svg"><text x="275" y="165" fill="#e6edf5" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="94" font-weight="600" letter-spacing="-4">GitKitten</text></svg>`,
);

await sharp({ create: { width: 760, height: 260, channels: 4, background: '#00000000' } })
  .composite([
    { input: logo, left: 10, top: 10 },
    { input: label, left: 0, top: 0 },
  ])
  .png()
  .toFile(fileURLToPath(new URL('gitkitten-wordmark-dark.png', directory)));

const lightLabel = Buffer.from(label.toString().replace('#e6edf5', '#202838'));
await sharp({ create: { width: 760, height: 260, channels: 4, background: '#00000000' } })
  .composite([
    { input: logo, left: 10, top: 10 },
    { input: lightLabel, left: 0, top: 0 },
  ])
  .png()
  .toFile(fileURLToPath(new URL('gitkitten-wordmark-light.png', directory)));

const sizes = [16, 32, 64, 256];
const previews = await Promise.all(
  sizes.map(async (size) => ({
    input: await sharp(fileURLToPath(appIcon)).resize(size, size).png().toBuffer(),
    left: sizes.slice(0, sizes.indexOf(size)).reduce((total, n) => total + n + 30, 20),
    top: 20,
  })),
);
await fs.mkdir(new URL('../test-results/', import.meta.url), { recursive: true });
for (const [name, color] of [
  ['dark', '#11151d'],
  ['light', '#f7f8fa'],
]) {
  await sharp({ create: { width: 510, height: 296, channels: 4, background: color } })
    .composite(previews)
    .png()
    .toFile(fileURLToPath(new URL(`../test-results/icon-sizes-${name}.png`, import.meta.url)));
}
// Call the checked-in npm dependency rather than downloading a separate CLI.
execFileSync(
  process.execPath,
  ['node_modules/@tauri-apps/cli/tauri.js', 'icon', 'public/brand/gitkitten-app-icon.png'],
  { stdio: 'inherit' },
);

// Replace just the macOS container; ICO and Linux PNGs remain transparent.
const macOutput = new URL('../test-results/macos-icons/', import.meta.url);
execFileSync(
  process.execPath,
  [
    'node_modules/@tauri-apps/cli/tauri.js',
    'icon',
    fileURLToPath(macIcon),
    '--output',
    fileURLToPath(macOutput),
  ],
  { stdio: 'inherit' },
);
await fs.copyFile(
  new URL('icon.icns', macOutput),
  new URL('../src-tauri/icons/icon.icns', import.meta.url),
);

await import('./installer-brand.mjs');
