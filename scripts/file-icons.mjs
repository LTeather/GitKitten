// Copies the Material Icon Theme file icons GitKitten uses into the app.
// Run `npm run icons` after upgrading the material-icon-theme dev dependency.
// Only file icons are kept: folder icons and light-theme variants are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = path.join(root, 'node_modules', 'material-icon-theme');
const manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'dist', 'material-icons.json'), 'utf8'));
const { version } = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));

const iconDir = path.join(root, 'public', 'file-icons');
const mapFile = path.join(root, 'src', 'generated', 'file-icons.json');

const lower = (record) =>
  Object.fromEntries(
    Object.entries(record)
      .map(([key, id]) => [key.toLowerCase(), id])
      .sort(([a], [b]) => a.localeCompare(b)),
  );
const fileNames = lower(manifest.fileNames);
const fileExtensions = lower(manifest.fileExtensions);
const used = new Set([
  ...Object.values(fileNames),
  ...Object.values(fileExtensions),
  manifest.file,
]);

fs.rmSync(iconDir, { recursive: true, force: true });
fs.mkdirSync(iconDir, { recursive: true });
for (const id of [...used].sort()) {
  const iconPath = manifest.iconDefinitions[id]?.iconPath;
  if (!iconPath) throw new Error(`No icon definition for ${id}`);
  const svg = fs.readFileSync(path.join(pkg, 'dist', iconPath), 'utf8');
  // Icons are shown as images, but refuse anything active rather than ship it.
  if (/<script|\son\w+\s*=|javascript:/i.test(svg)) throw new Error(`Unexpected content in ${id}`);
  fs.writeFileSync(path.join(iconDir, `${id}.svg`), svg);
}
fs.copyFileSync(path.join(pkg, 'LICENSE'), path.join(iconDir, 'LICENSE'));

fs.mkdirSync(path.dirname(mapFile), { recursive: true });
fs.writeFileSync(
  mapFile,
  JSON.stringify({ version, file: manifest.file, fileNames, fileExtensions }, null, 2) + '\n',
);
console.log(`Copied ${used.size} file icons from material-icon-theme ${version}.`);
