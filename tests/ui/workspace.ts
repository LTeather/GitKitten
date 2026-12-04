import { expect, type Page } from '@playwright/test';

export async function openWorkspace(page: Page, options: Record<string, unknown> = {}) {
  // Never reach GitHub: avatars fail (testing the fallback) or, when asked, are a local image.
  await page.route('https://avatars.githubusercontent.com/**', (route) =>
    options.avatars
      ? route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#e8a33d"/></svg>',
        })
      : route.abort(),
  );
  await page.route(/^http:\/\/127\.0\.0\.1:\d+\/$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace('/src/main.tsx', '/tests/ui/desktop-entry.ts'),
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in with GitHub', exact: true }).click();
  await expect(page.getByRole('button', { name: /Open a repository/ })).toBeEnabled();
  await page.evaluate(
    (options) => Object.assign((window as any).__gitkittenTest, options),
    options,
  );
  await page.getByRole('button', { name: /cat \/projects\/cat/ }).click();
  await expect(page.getByRole('heading', { name: 'Commit history' })).toBeVisible();
}
