import { readFileSync, writeFileSync } from 'node:fs';

// Only the public verification key belongs in the app. The private key stays in CI.
const pubkey = process.env.GITKITTEN_UPDATER_PUBLIC_KEY?.trim();
if (!pubkey) throw new Error('Set GITKITTEN_UPDATER_PUBLIC_KEY to the contents of the .pub file.');
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
config.plugins.updater.pubkey = pubkey;
config.bundle.createUpdaterArtifacts = true;
writeFileSync('src-tauri/tauri.conf.json', `${JSON.stringify(config, null, 2)}\n`);
