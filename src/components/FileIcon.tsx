import { useEffect, useState, useSyncExternalStore } from 'react';

export interface FileIconMap {
  file: string;
  fileNames: Record<string, string>;
  fileExtensions: Record<string, string>;
}

/**
 * The Material Icon Theme icon for a path, matched the way the VS Code theme
 * does: the exact file name, then the longest matching extension, then the
 * generic file icon. Icons and the map are bundled directly from the npm package.
 */
export function fileIconId(map: FileIconMap, path: string): string {
  const name = (path.split(/[\\/]/).pop() || path).toLowerCase();
  if (map.fileNames[name]) return map.fileNames[name];
  const parts = name.split('.');
  for (let i = 1; i < parts.length; i++) {
    const id = map.fileExtensions[parts.slice(i).join('.')];
    if (id) return id;
  }
  return map.file;
}

const TYPE_NAMES: Record<string, string> = {
  file: 'File',
  readme: 'Readme',
  react_ts: 'React TypeScript',
  react: 'React JavaScript',
  typescript: 'TypeScript',
  'typescript-def': 'TypeScript declaration',
  javascript: 'JavaScript',
  css: 'CSS stylesheet',
  sass: 'Sass stylesheet',
  less: 'Less stylesheet',
  html: 'HTML',
  markdown: 'Markdown',
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  rust: 'Rust',
  python: 'Python',
  go: 'Go',
  java: 'Java',
  csharp: 'C#',
  cpp: 'C++',
  c: 'C',
  php: 'PHP',
  ruby: 'Ruby',
  swift: 'Swift',
  kotlin: 'Kotlin',
  console: 'Shell script',
  powershell: 'PowerShell script',
  nodejs: 'Node.js package',
  git: 'Git configuration',
  docker: 'Docker',
  image: 'Image',
  svg: 'SVG image',
  font: 'Font',
  pdf: 'PDF',
  zip: 'Archive',
  lock: 'Lock file',
  license: 'Licence',
  settings: 'Settings',
  certificate: 'Certificate',
  key: 'Key',
  log: 'Log',
  database: 'Database',
  vite: 'Vite configuration',
  vitest: 'Vitest test',
  test: 'Test',
};

/** A readable file type for an icon id, e.g. `react_ts` → "React TypeScript file". */
export function fileTypeLabel(id: string): string {
  const name =
    TYPE_NAMES[id] ??
    id
      .split(/[_-]+/)
      .filter(Boolean)
      .map((word) =>
        word.length <= 2 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1),
      )
      .join(' ');
  return /\b(file|script|image|stylesheet|configuration|package|declaration|archive|test)\b/i.test(
    name,
  )
    ? name
    : `${name} file`;
}

// The map is large, so it loads as its own chunk the first time an icon renders.
type IconBundle = FileIconMap & { urls: Record<string, string>; light: FileIconMap };
let loaded: IconBundle | null = null;
let loading: Promise<IconBundle> | null = null;
function loadMap() {
  loading ??= import('virtual:gitkitten-file-icons').then((module) => {
    loaded = module.default;
    return loaded;
  });
  return loading;
}

function subscribeTheme(callback: () => void) {
  window.addEventListener('gitkitten-theme-change', callback);
  return () => window.removeEventListener('gitkitten-theme-change', callback);
}
function currentTheme() {
  return document.documentElement.dataset.theme;
}
export function FileIcon({ path }: { path: string }) {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme);
  const [map, setMap] = useState(loaded);
  useEffect(() => {
    if (map) return;
    let active = true;
    void loadMap().then((next) => active && setMap(next));
    return () => {
      active = false;
    };
  }, [map]);
  const id = map && fileIconId(theme === 'light' ? map.light : map, path);
  const typeId = map && fileIconId(map, path);
  return (
    <span
      className="file-icon"
      aria-hidden="true"
      data-tooltip={typeId ? fileTypeLabel(typeId) : undefined}
    >
      {id && map && <img src={map.urls[id]} alt="" width={16} height={16} />}
    </span>
  );
}
