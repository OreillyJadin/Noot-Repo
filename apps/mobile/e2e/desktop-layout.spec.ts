import { expect, test, type Page } from '@playwright/test';
import { DEV_PASSWORD } from '../../../scripts/_devPassword.mjs';

async function signIn(page: Page, email = 'student@crimson.ua.edu') {
  // Layout checks must not be covered by an unrelated confirmation from a previous
  // booking run on the same local stack. Notification behavior has its own tests.
  await page.route((url) => url.pathname.endsWith('/rest/v1/notifications'), (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.continue(),
  );
  await page.goto('/signin');
  await page.getByPlaceholder('yourname@crimson.ua.edu').fill(email);
  await page.getByPlaceholder('Your password').fill(DEV_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/signin/);
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('landing shows distinct course icons and Get started on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Great Minds Grow Together' })).toBeVisible();
  await expect(page.getByText('Connect with tutors or become one yourself.')).toBeVisible();
  const shapes = new Set<string>();
  for (const code of ['MGT 300', 'CH 101', 'MATH 125', 'BSC 114', 'EC 110']) {
    const button = page.getByRole('button', { name: `${code}, Get started`, exact: true });
    await expect(button).toBeVisible();
    await expect(button.locator('svg')).toHaveCount(2);
    shapes.add(await button.locator('svg').first().innerHTML());
  }
  expect(shapes.size).toBe(5);
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'MATH 125, Get started', exact: true }).click();
  await expect(page).toHaveURL(/\/signup$/);
});

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`landing and auth use desktop space at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const content = await page.getByTestId('desktop-content').boundingBox();
    expect(content!.width).toBeGreaterThan(1200);
    await expect(page.getByRole('heading', { name: 'Great Minds Grow Together' })).toBeVisible();
    await expect(page.getByText('Connect with tutors or become one yourself.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign up', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /with \.edu email|already have an account/i })).toHaveCount(0);
    await expect(page.getByText('Same campus. Same classes.')).toBeVisible();
    await noHorizontalOverflow(page);
    await page.getByRole('button', { name: 'MGT 300, Get started', exact: true }).click();
    await expect(page).toHaveURL(/\/signup$/);
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const email = page.getByPlaceholder('yourname@crimson.ua.edu');
    expect((await email.boundingBox())!.width).toBeLessThan(500);
    await expect(page.getByText('YOUR CAMPUS. YOUR PEOPLE.')).toBeVisible();
    await email.focus();
    await page.keyboard.press('Tab');
    await expect(page.getByPlaceholder('Your password')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/forgot_password$/);
    await noHorizontalOverflow(page);
  });

  test(`student workspace and discovery adapt at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await signIn(page);
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    const columns = page.getByTestId('desktop-columns').filter({ visible: true });
    await expect(columns).toBeVisible();
    const main = await columns.locator(':scope > div').nth(0).boundingBox();
    const aside = await columns.locator(':scope > div').nth(1).boundingBox();
    expect(aside!.x).toBeGreaterThanOrEqual(main!.x + main!.width);
    expect((await page.getByTestId('desktop-content').boundingBox())!.width).toBeGreaterThan(1000);
    await noHorizontalOverflow(page);

    await page.getByRole('link', { name: 'Search', exact: true }).click();
    await page.getByLabel('Search tutors by course or name').fill('MGT 300');
    const grid = page.getByTestId('desktop-card-grid').filter({ visible: true });
    await expect(grid).toBeVisible();
    await expect.poll(() => grid.locator(':scope > div').count()).toBeGreaterThanOrEqual(2);
    const first = await grid.locator(':scope > div').nth(0).boundingBox();
    const second = await grid.locator(':scope > div').nth(1).boundingBox();
    expect(first!.y).toEqual(second!.y);
    expect(second!.x).toBeGreaterThan(first!.x);
    await grid.getByRole('button', { name: /Sara W\./ }).first().click();
    await expect(page.getByText('Courses & rates', { exact: true })).toBeVisible();
    // Drill-down forms/details remain bounded rather than becoming monitor-wide.
    expect((await page.getByTestId('desktop-content').boundingBox())!.width).toBeLessThanOrEqual(800);
    await noHorizontalOverflow(page);
  });
}

test('phone web keeps bottom navigation and a linear dashboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.getByTestId('desktop-columns')).toHaveCount(0);
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByLabel('Search tutors by course or name').fill('MGT 300');
  await expect(page.getByTestId('desktop-card-grid')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Sara W\./ }).first()).toBeVisible();
  await noHorizontalOverflow(page);
});

test('tutor home and profile use desktop columns', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, 'sara@crimson.ua.edu');
  // The seeded tutor also has a student role. Switch through the profile UI.
  await page.getByRole('link', { name: 'Profile', exact: true }).click();
  const tutorMode = page.getByRole('button', { name: 'View as Tutor' });
  if ((await tutorMode.getAttribute('aria-selected')) !== 'true') await tutorMode.click();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page).toHaveURL(/\/tutor_home$/);
  await expect(page.getByTestId('desktop-columns').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('This week', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Profile', exact: true }).click();
  await expect(page.getByTestId('desktop-columns').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('Preferences', { exact: true })).toBeVisible();
  await noHorizontalOverflow(page);
});
