/** True when GitKitten runs in the browser against the simulated sandbox. */
export const inSandbox = () =>
  (globalThis as { __GITKITTEN_SANDBOX__?: boolean }).__GITKITTEN_SANDBOX__ === true;
