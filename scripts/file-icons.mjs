import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = fileURLToPath(new URL('../node_modules/material-icon-theme/', import.meta.url));
export function fileIconData() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(packageRoot, 'dist/material-icons.json'), 'utf8'),
  );
  const lower = (record) =>
    Object.fromEntries(Object.entries(record).map(([key, id]) => [key.toLowerCase(), id]));
  const map = {
    file: manifest.file,
    fileNames: lower(manifest.fileNames),
    fileExtensions: lower(manifest.fileExtensions),
  };
  const light = manifest.light ?? {};
  map.light = {
    file: light.file ?? map.file,
    fileNames: lower({ ...manifest.fileNames, ...light.fileNames }),
    fileExtensions: lower({ ...manifest.fileExtensions, ...light.fileExtensions }),
  };
  const ids = new Set([
    map.file,
    ...Object.values(map.fileNames),
    ...Object.values(map.fileExtensions),
    map.light.file,
    ...Object.values(map.light.fileNames),
    ...Object.values(map.light.fileExtensions),
  ]);
  const files = Object.fromEntries(
    [...ids].map((id) => {
      const definition = manifest.iconDefinitions[id];
      if (!definition) throw new Error(`Missing file icon definition: ${id}`);
      const file = path.resolve(packageRoot, 'dist', definition.iconPath);
      const svg = fs.readFileSync(file, 'utf8');
      if (/<script|\son\w+\s*=|javascript:/i.test(svg))
        throw new Error(`Unexpected active content in ${id}`);
      return [id, file];
    }),
  );
  return { map, files };
}
export function fileIconsPlugin() {
  const virtualId = 'virtual:gitkitten-file-icons';
  return {
    name: 'gitkitten-file-icons',
    resolveId(id) {
      if (id === virtualId) return '\0' + virtualId;
    },
    load(id) {
      if (id !== '\0' + virtualId) return;
      const { map, files } = fileIconData();
      const imports = Object.entries(files).map(([key, file], i) => ({
        key,
        variable: `icon${i}`,
        file,
      }));
      return (
        imports
          .map(
            ({ variable, file }) =>
              `import ${variable} from ${JSON.stringify(file.replaceAll('\\', '/') + '?url&no-inline')};`,
          )
          .join('\n') +
        `\nexport default { ...${JSON.stringify(map)}, urls: { ${imports.map(({ key, variable }) => `${JSON.stringify(key)}: ${variable}`).join(',')} } };`
      );
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'licenses/material-icon-theme.txt',
        source: fs.readFileSync(path.join(packageRoot, 'LICENSE'), 'utf8'),
      });
    },
  };
}
