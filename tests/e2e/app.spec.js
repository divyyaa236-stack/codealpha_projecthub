const { test, expect } = require('@playwright/test');

test('loads the public landing page', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Project Hub');
  await expect(page.locator('#landing-view')).toBeVisible();
  await expect(page.locator('#auth-view')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get Started' }).first()).toBeVisible();
  const health = await page.request.get('/api/health');
  await expect(health).toBeOK();
});

test('landing page Get Started opens registration form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create your first board' }).first().click();
  await expect(page.locator('#auth-view')).toBeVisible();
  await expect(page.locator('#login-button')).toHaveText('Create account');
  await expect(page.locator('#register-button')).toHaveText('Back to sign in');
});

test('landing page Sign in opens login form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in' }).first().click();
  await expect(page.locator('#auth-view')).toBeVisible();
  await expect(page.locator('#login-button')).toHaveText('Sign in');
});

test('registration form mode can be entered and exited without losing the sign-in flow', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create your first board' }).first().click();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await expect(page.locator('#register-button')).toHaveText('Back to sign in');
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
