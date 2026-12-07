/** True when GitKitten runs in the browser against the simulated sandbox. */
export const inSandbox = () =>
  (globalThis as { __GITKITTEN_SANDBOX__?: boolean }).__GITKITTEN_SANDBOX__ === true;

/** Only the three bundled portraits are accepted, and only in browser sandbox mode. */
export const isSandboxAvatar = (url?: string | null) =>
  inSandbox() &&
  /^\/sandbox\/avatars\/(demo-kitten|tabby-reviewer|calico-ops)\.webp$/.test(url ?? '');
