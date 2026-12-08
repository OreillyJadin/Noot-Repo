import { expect, test, type Page } from '@playwright/test';
import { DEV_PASSWORD } from '../../../scripts/_devPassword.mjs';
import { GUIDELINES_VERSION } from '../lib/guidelines';

const STUDENT = process.env.E2E_STUDENT_EMAIL ?? 'student@crimson.ua.edu';

async function signIn(page: Page) {
  await page.goto('/signin');
  await page.getByPlaceholder('yourname@crimson.ua.edu').fill(STUDENT);
  await page.getByPlaceholder('Your password').fill(DEV_PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/signin/);
}

test('auth Back works from a direct entry and reset does not duplicate sign-in', async ({ page }) => {
  await page.goto('/signup');
  await page.getByRole('button', { name: 'Send verification link' }).click();
  await expect(page.getByRole('alert').getByText('Enter your full name.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveAttribute('aria-live', 'polite');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByText('Forgot password?', { exact: true }).click();
  await page.getByRole('button', { name: 'Back to sign in', exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/signin$/);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('personal info stays non-editable on load failure and can be retried', async ({ page }) => {
  await signIn(page);
  let fail = true;
  await page.route('**/rest/v1/users?*', (route) =>
    fail ? route.fulfill({ status: 400, json: { message: 'Fixture: account read unavailable' } }) : route.continue(),
  );
  await page.goto('/edit_personal');
  await expect(page.getByText('Couldn’t load your personal info', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);

  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(page.getByText(STUDENT, { exact: true })).toBeVisible();
});

test('ambassador dashboard distinguishes a failed load from an empty referral list', async ({ page }) => {
  await signIn(page);
  let fail = true;
  await page.route('**/rest/v1/rpc/my_invites', (route) =>
    fail ? route.fulfill({ status: 400, json: { message: 'Fixture: referrals unavailable' } }) : route.fulfill({ json: [] }),
  );
  await page.goto('/ambassador_home');
  await expect(page.getByText('Balance unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('No invites yet', { exact: true })).toHaveCount(0);

  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No invites yet', { exact: true })).toBeVisible();
});

test('onboarding announces which role is selected', async ({ page }) => {
  await signIn(page);
  await page.goto('/role');
  await expect(page.getByRole('radio', { name: "I'm a student" })).toBeChecked();
  const tutor = page.getByRole('radio', { name: 'I want to tutor' });
  await tutor.click();
  await expect(tutor).toBeChecked();
  await expect(page.getByRole('button', { name: 'Continue as Tutor' })).toBeVisible();
});

test('role picker follows keyboard focus and selection without a mouse', async ({ page }) => {
  await signIn(page);
  await page.goto('/role');
  const group = page.getByRole('radiogroup', { name: 'How will you start?' });
  const student = group.getByRole('radio', { name: "I'm a student" });
  const tutor = group.getByRole('radio', { name: 'I want to tutor' });
  await page.keyboard.press('Tab');
  if (!(await student.evaluate((element) => element === document.activeElement))) {
    await page.keyboard.press('Tab');
  }
  await expect(student).toBeFocused();
  await expect(student).toBeChecked();
  await page.keyboard.press('ArrowDown');
  await expect(tutor).toBeFocused();
  await expect(tutor).toBeChecked();
  await expect(student).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(tutor).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(student).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(student).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Continue as Student' })).toBeFocused();
});

test('student profile blocks duplicate saves in flight and recovers after a failed save', async ({ page }) => {
  await signIn(page);
  let personalUpdates = 0;
  let courseUpdates = 0;
  const firstUpdate = Promise.withResolvers<void>();

  await page.route('**/rest/v1/users?*', async (route) => {
    const request = route.request();
    if (request.method() === 'GET' && new URL(request.url()).searchParams.get('select')?.includes('user_roles(role)')) {
      const response = await route.fetch();
      const rows = await response.json();
      return route.fulfill({
        response,
        json: rows.map((row: object) => ({
          ...row, first_name: 'Alex', last_name: 'Rivera', year: 'Sophomore', major: 'Undecided',
        })),
      });
    }
    if (request.method() !== 'PATCH') return route.continue();
    if ('courses' in request.postDataJSON()) {
      courseUpdates++;
    } else if (++personalUpdates === 1) {
      await firstUpdate.promise;
      return route.fulfill({ status: 400, json: { message: 'Fixture: profile write unavailable' } });
    }
    return route.fulfill({ status: 204 });
  });

  await page.goto('/student_profile');
  await expect(page.locator('input[value="Alex"]')).toBeVisible();
  const complete = page.getByRole('button', { name: 'Complete profile' });
  await complete.click();
  const saving = page.getByRole('button', { name: 'Saving…' });
  try {
    await expect(saving).toBeDisabled();
    await expect.poll(() => personalUpdates).toBe(1);
    await saving.evaluate((button) => (button as HTMLElement).click());
    expect(personalUpdates + courseUpdates).toBe(1);
  } finally {
    firstUpdate.resolve();
  }
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save your profile. Please try again.');
  await expect(page.getByRole('alert')).toHaveAttribute('aria-live', 'polite');
  expect(personalUpdates + courseUpdates).toBe(1);
  await expect(complete).toBeEnabled();
  await complete.click();
  await expect(page).not.toHaveURL(/\/student_profile$/);
  expect(personalUpdates).toBe(2);
  expect(courseUpdates).toBe(1);
});

async function openAdminHub(page: Page, failures: { queues?: boolean; calendar?: boolean }) {
  const id = '00000000-0000-4000-8000-000000000001';
  const email = 'admin-fixture@crimson.ua.edu';
  const user = { id, email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
  const now = new Date().toISOString();
  const tokenPart = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const accessToken = [
    tokenPart({ alg: 'HS256', typ: 'JWT' }),
    tokenPart({ sub: id, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3600 }),
    'fixture',
  ].join('.');
  await page.route('**/auth/v1/**', (route) => {
    if (new URL(route.request().url()).pathname.endsWith('/token')) {
      return route.fulfill({ json: { access_token: accessToken, refresh_token: 'fixture', token_type: 'bearer', expires_in: 3600, user } });
    }
    return route.fulfill({ json: user });
  });
  await page.route('**/rest/v1/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/users')) {
      return route.fulfill({ json: [{
        id, email, first_name: 'Admin', user_roles: [{ role: 'admin' }], active_role: 'student',
        status: 'active', date_of_birth: '2000-01-01', terms_accepted_at: now,
        guidelines_accepted_at: now, guidelines_version: GUIDELINES_VERSION,
      }] });
    }
    if ((failures.queues && path.endsWith('/content_reports')) ||
        (failures.calendar && path.endsWith('/bookings') && request.method() === 'GET')) {
      return route.fulfill({ status: 400, json: { message: 'Fixture: dashboard read unavailable' } });
    }
    if (request.method() === 'HEAD') return route.fulfill({ headers: { 'content-range': '*/0' } });
    return route.fulfill({ json: [] });
  });

  await page.goto('/signin');
  await page.getByPlaceholder('yourname@crimson.ua.edu').fill(email);
  await page.getByPlaceholder('Your password').fill('fixture-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/signin/);
  await page.goto('/admin_home');
}

test('admin hub offers retry instead of showing failed queues or calendar as empty', async ({ page }) => {
  const failures = { queues: true, calendar: true };
  await openAdminHub(page, failures);
  await expect(page.getByText('Couldn’t load queue counts.', { exact: true })).toBeVisible();
  await expect(page.getByText('Couldn’t load upcoming events', { exact: true })).toBeVisible();
  await expect(page.getByText('Nothing else scheduled', { exact: true })).toHaveCount(0);

  failures.queues = false;
  failures.calendar = false;
  await page.getByRole('button', { name: 'Retry queues' }).click();
  await expect(page.getByText('Nothing else scheduled', { exact: true })).toBeVisible();
  await expect(page.getByText('All caught up', { exact: true }).first()).toBeVisible();
});

test('admin calendar retries independently of queue errors', async ({ page }) => {
  const failures = { calendar: true };
  await openAdminHub(page, failures);
  const retry = page.getByRole('button', { name: 'Couldn’t load upcoming events, Tap to try again' });
  await expect(retry).toBeVisible();
  await expect(page.getByText('All caught up', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry queues' })).toHaveCount(0);
  await expect(page.getByText('Nothing else scheduled', { exact: true })).toHaveCount(0);

  failures.calendar = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(page.getByText('Nothing else scheduled', { exact: true })).toBeVisible();
});
