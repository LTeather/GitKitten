import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function releaseSigning(platform, env, root) {
  const required =
    platform === 'win32'
      ? [
          'AZURE_CLIENT_ID',
          'AZURE_TENANT_ID',
          'AZURE_SUBSCRIPTION_ID',
          'AZURE_SIGNING_ENDPOINT',
          'AZURE_SIGNING_ACCOUNT',
          'AZURE_SIGNING_CERTIFICATE_PROFILE',
        ]
      : platform === 'darwin'
        ? [
            'APPLE_CERTIFICATE',
            'APPLE_CERTIFICATE_PASSWORD',
            'APPLE_SIGNING_IDENTITY',
            'APPLE_ID',
            'APPLE_PASSWORD',
            'APPLE_TEAM_ID',
          ]
        : [];
  const configured = required.some((name) => env[name]?.trim());
  if (!configured && env.GITKITTEN_REQUIRE_PUBLISHER_SIGNING !== 'true') {
    return { enabled: false, config: {} };
  }
  const missing = required.filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`Release signing requires: ${missing.join(', ')}`);
  if (
    platform === 'darwin' &&
    !env.APPLE_SIGNING_IDENTITY.startsWith('Developer ID Application:')
  ) {
    throw new Error('Public macOS releases require a Developer ID Application identity.');
  }
  if (platform !== 'win32') return { enabled: platform === 'darwin', config: {} };
  const endpoint = new URL(env.AZURE_SIGNING_ENDPOINT);
  if (
    endpoint.protocol !== 'https:' ||
    !/^[a-z0-9]+\.codesigning\.azure\.net$/.test(endpoint.hostname) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.port ||
    endpoint.pathname !== '/' ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error('Use the regional HTTPS Azure Artifact Signing endpoint.');
  }
  return {
    enabled: true,
    config: {
      bundle: {
        windows: {
          signCommand: {
            cmd: 'pwsh',
            args: [
              '-NoProfile',
              '-NonInteractive',
              '-File',
              resolve(root, 'scripts/sign-windows.ps1'),
              '%1',
            ],
          },
        },
      },
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const signing = releaseSigning(process.platform, process.env, process.cwd());
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `enabled=${signing.enabled}\n`);
  }
  if (signing.config.bundle) {
    const name = 'src-tauri/tauri.conf.json';
    const config = JSON.parse(readFileSync(name, 'utf8'));
    Object.assign(config.bundle.windows, signing.config.bundle.windows);
    writeFileSync(name, `${JSON.stringify(config, null, 2)}\n`);
  }
}
