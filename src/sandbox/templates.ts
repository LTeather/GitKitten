// A few of GitHub's templates for new repositories, shortened.
import type { StarterFiles } from '../types';

export const gitignores: Record<string, string> = {
  Node: 'node_modules/\ndist/\n.env\n*.log\n',
  Python: '__pycache__/\n*.py[cod]\n.venv/\ndist/\n',
  Rust: 'target/\n**/*.rs.bk\n',
  Unity: '[Ll]ibrary/\n[Tt]emp/\n[Oo]bj/\n[Bb]uild/\n',
};
export const licenses: Record<string, { name: string; text: string }> = {
  'apache-2.0': {
    name: 'Apache License 2.0',
    text: 'Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/\n',
  },
  mit: {
    name: 'MIT License',
    text: 'MIT License\n\nCopyright (c) [year] [fullname]\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software…\n',
  },
};

/** The working files a new repository starts with. */
export function starterFiles(name: string, files: StarterFiles | null, owner: string) {
  const result: Record<string, string> = {};
  if (files?.readme) result['README.md'] = `# ${name}\n`;
  if (files?.gitignore) result['.gitignore'] = gitignores[files.gitignore];
  if (files?.license)
    result.LICENSE = licenses[files.license].text
      .replace('[year]', String(new Date().getFullYear()))
      .replace('[fullname]', owner);
  return result;
}
