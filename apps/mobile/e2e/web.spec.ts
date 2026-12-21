// The flows a laptop user needs first: sign in, find a tutor, book (and pay), chat.
// Seed data: supabase/seed_demo.mjs (student@ / Sara W., DEV_PASSWORD).
// Payment: with no Stripe key on the functions, create-payment-intent returns a simulated
// intent and checkout confirms without a card. Set E2E_STRIPE=1 (functions given a test
// sk_test_ key, web built with the matching pk_test_) to pay with test card 4242 instead.
// Locally: `pnpm build:web && pnpm e2e:web` against `supabase start` + `supabase functions serve`.
// After a `supabase db reset`, restart the realtime container (docker restart
// supabase_realtime_noot) or live chat messages never arrive and the chat step fails.
import { test, expect, type Page } from '@playwright/test';
import { DEV_PASSWORD } from '../../../scripts/_devPassword.mjs';

const STUDENT = 'student@crimson.ua.edu';
const TUTOR = 'sara@crimson.ua.edu';

// Screens behind the current one stay mounted, so a text can match more than once; check the
// copy that's on screen.
function onScreen(page: Page, text: string, timeout?: number) {
  return expect(page.getByText(text, { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout });
}

async function failNextResponse(page: Page, url: string | RegExp) {
  await page.route(url, (route) => route.fulfill({
    status: 400,
    headers: { 'access-control-allow-origin': '*' },
    json: { message: 'Test request failed' },
  }), { times: 1 });
}

function watchMessageSubscription(page: Page) {
  let subscribed = false;
  page.on('websocket', (socket) => {
    if (!socket.url().includes('/realtime/v1/websocket')) return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const [, , topic, event, reply] = JSON.parse(payload);
      if (topic?.startsWith('realtime:messages:') && event === 'phx_reply' && reply?.status === 'ok'
        && reply.response?.postgres_changes?.some((change: { table: string }) => change.table === 'messages')) {
        subscribed = true;
      }
    });
  });
  return () => subscribed;
}

async function signIn(page: Page, email: string) {
  await page.goto('/signin');
  await page.getByPlaceholder('yourname@crimson.ua.edu').fill(email);
  await page.getByPlaceholder('Your password').fill(DEV_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/signin/);
}

async function openSara(page: Page) {
  await page.getByRole('link', { name: 'Search' }).click();
  await page.getByLabel('Search tutors by course or name').fill('Sara');
  await page.getByRole('button', { name: /^Sara W\./ }).first().click();
  await expect(page.getByText('Courses & rates')).toBeVisible();
}

test('student booking profiles do not expose or request tutor reviews', async ({ page }) => {
  const reviewRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/rest/v1/reviews') && url.searchParams.has('subject_user_id')) {
      reviewRequests.push(request.url());
    }
  });

  await signIn(page, STUDENT);
  await openSara(page);
  await expect(page.getByText('Reviews', { exact: true })).toHaveCount(0);
  await expect(page.getByText('No published reviews yet.', { exact: true })).toHaveCount(0);
  expect(reviewRequests).toEqual([]);
});

// Sara holds both roles and the seed leaves her in student mode; switch the way a user would.
async function viewAsTutor(page: Page) {
  await page.getByRole('link', { name: 'Profile' }).click();
  const tutorMode = page.getByRole('button', { name: 'View as Tutor' });
  if ((await tutorMode.getAttribute('aria-selected')) !== 'true') await tutorMode.click();
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/\/tutor_home/);
}

async function payWithTestCard(page: Page) {
  const card = page.frameLocator('iframe[title="Secure payment input frame"]');
  await card.getByPlaceholder('1234 1234 1234 1234').fill('4242424242424242');
  await card.getByPlaceholder('MM / YY').fill('12 / 34');
  await card.getByPlaceholder('CVC').fill('123');
  const zip = card.getByPlaceholder('12345');
  if (await zip.count()) await zip.fill('35401');
  await page.getByRole('button', { name: /^(Pay|Save card)/ }).click();
}

test('sign in opens the app with the laptop side nav', async ({ page }) => {
  await signIn(page, STUDENT);
  await expect(page.getByRole('navigation')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Home' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sessions' })).toBeVisible();
});

test('Home replaces a stale next session with an error and can retry', async ({ page }) => {
  await page.clock.install();
  const booking = {
    tutor_id: '11111111-1111-4111-8111-111111111111',
    subject: 'Refresh test session',
    scheduled_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    duration_minutes: 60,
    status: 'confirmed',
  };
  let fail = false;
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.has('scheduled_at') &&
      url.searchParams.get('status') === 'in.(pending,confirmed)' && url.searchParams.has('student_id'),
    (route) => fail ? route.abort() : route.fulfill({ json: [booking] }),
  );
  await signIn(page, STUDENT);
  const nextSession = page.getByText('Next session', { exact: true });
  await expect(nextSession).toBeVisible();

  fail = true;
  await page.clock.fastForward(30_000);
  await onScreen(page, 'Couldn’t load your next session.');
  await expect(nextSession).not.toBeVisible();
  await expect(page.getByText('No upcoming sessions', { exact: true })).not.toBeVisible();

  fail = false;
  await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).click();
  await expect(nextSession).toBeVisible();
});

test('search finds a tutor and opens the profile', async ({ page }) => {
  await signIn(page, STUDENT);
  await openSara(page);
  await expect(page.getByText('MGT 300').filter({ visible: true }).first()).toBeVisible();
});

test('a virtual session emails the computer link and can still be joined immediately', async ({ page }) => {
  const bookingId = '11111111-1111-4111-8111-111111111111';
  const room = 'noot-abcd1234';
  const booking = {
    id: bookingId, tutor_id: bookingId, student_id: bookingId, subject: 'Virtual session QA',
    scheduled_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    duration_minutes: 60, status: 'confirmed', session_type: 'video',
    daily_room_name: room, video_link_sent_at: new Date().toISOString(),
  };
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.has('student_id')
      && url.searchParams.get('status') === 'in.(pending,confirmed)',
    (route) => route.fulfill({ json: [booking] }),
  );
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.get('id') === `eq.${bookingId}`,
    (route) => route.fulfill({ json: booking }),
  );
  const requests: unknown[] = [];
  await page.route('**/functions/v1/join-video-session', (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    return route.fulfill({ json: body.action ? { sent: true } : { url: `https://noot-sim.daily.co/${room}?t=sim` } });
  });
  await signIn(page, STUDENT);
  await page.getByRole('link', { name: 'Sessions' }).click();
  await page.getByRole('button', { name: 'Join video session', exact: true }).click();
  await onScreen(page, 'Link sent to your Noot email. Open it on your computer.');
  await expect(page).toHaveURL(/\/sessions/);
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: 'Join quickly from your phone' }).click();
  await onScreen(page, 'Simulated call · video and audio unavailable');
  expect(requests).toEqual([{ bookingId, action: 'email-computer-link' }, { bookingId }]);
});

test('live sessions show the extension reminder, request, and tutor decision', async ({ browser, page }) => {
  await page.clock.install();
  const bookingId = '11111111-1111-4111-8111-111111111111';
  const extensionId = '22222222-2222-4222-8222-222222222222';
  const booking = {
    id: bookingId, tutor_id: extensionId, student_id: bookingId, subject: 'Extension QA',
    scheduled_at: new Date(Date.now() - 46 * 60_000).toISOString(),
    duration_minutes: 60, status: 'confirmed', session_type: 'in_person',
  };
  let pending = false;
  let optionsRead = 0;
  async function stubLive(target: Page, role: 'student' | 'tutor') {
    await target.route(
      (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.has(`${role}_id`)
        && url.searchParams.get('status') === 'in.(pending,confirmed)',
      (route) => route.fulfill({ json: [booking] }),
    );
    await target.route('**/functions/v1/session-extension', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.bookingId).toBe(bookingId);
      const request = { id: extensionId, status: 'pending', minutes: 15, amountCents: 585 };
      switch (body.action) {
        case 'options':
          optionsRead += 1;
          return route.fulfill({ json: {
            durationMinutes: booking.duration_minutes,
            options: role === 'student' && !pending && booking.duration_minutes === 60 ? [{ minutes: 15, amountCents: 585 }] : [],
            request: pending ? request : null,
          } });
        case 'start':
          expect(body.minutes).toBe(15);
          return route.fulfill({ json: { id: extensionId, amountCents: 585, authorized: true } });
        case 'submit':
          pending = true;
          return route.fulfill({ json: request });
        case 'approve':
          pending = false;
          booking.duration_minutes = 75;
          return route.fulfill({ json: { ...request, status: 'approved' } });
        default:
          throw new Error(`Unexpected action: ${body.action}`);
      }
    });
  }
  await stubLive(page, 'student');
  await signIn(page, STUDENT);
  await page.getByRole('link', { name: 'Sessions' }).click();
  await page.getByRole('tab', { name: /^Live/ }).click();
  await onScreen(page, '15 minutes or less remaining. Would you like to extend?');
  await expect(page.getByRole('button', { name: 'Session completed' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Report no-show' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Message' }).filter({ visible: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Extend time' }).click();
  await page.getByRole('button', { name: 'Add 15 min · $5.85' }).click();
  await onScreen(page, 'Waiting for your tutor to approve 15 extra minutes.');

  const tutor = await browser.newPage({ baseURL: new URL(page.url()).origin });
  try {
    await stubLive(tutor, 'tutor');
    await signIn(tutor, TUTOR);
    await viewAsTutor(tutor);
    await tutor.getByRole('link', { name: 'Sessions' }).click();
    await tutor.getByRole('tab', { name: /^Live/ }).click();
    await expect(tutor.getByRole('button', { name: 'Deny extra time' })).toBeVisible();
    await tutor.getByRole('button', { name: 'Approve extra time' }).click();
    await expect(tutor.getByRole('button', { name: 'Deny extra time' })).toHaveCount(0);
    await page.clock.fastForward(5_000);
    await expect(page.getByText(/^(2[5-9]|30):\d\d remaining$/)).toBeVisible();
    expect(optionsRead).toBeGreaterThan(1);
  } finally {
    await tutor.close();
  }
});

test('browse and search distinguish failed tutor loads from an empty catalog and can retry', async ({ page }) => {
  await signIn(page, STUDENT);
  const catalog = (url: URL) => url.pathname.endsWith('/rest/v1/tutor_public_profiles') && url.searchParams.has('approval_status');
  await page.route(catalog, (route) => route.abort());
  await page.getByRole('link', { name: 'Search' }).click();
  await onScreen(page, 'Couldn’t load tutors');
  await expect(page.getByText('No tutors yet', { exact: true })).not.toBeVisible();
  await page.unroute(catalog);
  await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole('button', { name: /^Sara W\./ }).first()).toBeVisible();

  await page.route(catalog, (route) => route.abort());
  await page.getByRole('button', { name: 'See all tutors' }).click();
  const query = page.getByPlaceholder('Search a course or tutor');
  await query.fill('Sara');
  await onScreen(page, 'Couldn’t load tutors.');
  await page.unroute(catalog);
  await page.getByRole('button', { name: 'Try again', exact: true }).filter({ visible: true }).click();
  await expect(query).toHaveValue('Sara');
  await expect(page.getByRole('button', { name: /^Sara W\./ }).filter({ visible: true }).first()).toBeVisible();
});

async function openCheckout(page: Page) {
  await signIn(page, STUDENT);
  await openSara(page);
  await page.getByRole('button', { name: 'Book a session' }).click();

  await page.getByText('Exam Study', { exact: true }).click();
  // The day row opens on the first day with open times. Take its last open time, furthest from
  // the 2-hour booking cutoff; booked times are labelled "…, booked" so the pattern skips them.
  const slots = page.getByLabel(/^\d{1,2}:\d{2}\s?(AM|PM)( [A-Z]{2,4})?$/i).filter({ visible: true });
  await slots.last().click();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
}

for (const hasPreviousBooking of [false, true]) {
  test(`booking drafts an editable ${hasPreviousBooking ? 'repeat request' : 'first introduction'}`, async ({ page }) => {
    await page.route(
      (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.get('select') === 'id' &&
        url.searchParams.has('student_id') && url.searchParams.has('tutor_id') && url.searchParams.get('limit') === '1',
      (route) => route.fulfill({ json: hasPreviousBooking ? [{ id: '11111111-1111-4111-8111-111111111111' }] : [] }),
    );
    await signIn(page, STUDENT);
    await openSara(page);
    await page.getByRole('button', { name: 'Book a session' }).click();
    await page.getByText('Exam Study', { exact: true }).click();

    const message = page.getByRole('textbox', { name: 'Message to Sara' });
    if (hasPreviousBooking) {
      await onScreen(page, 'Pick a time to draft your message');
      await expect(message).toHaveValue('');
      const slot = page.getByLabel(/^\d{1,2}:\d{2}\s?(AM|PM)( [A-Z]{2,4})?$/i).filter({ visible: true }).last();
      const time = (await slot.getAttribute('aria-label'))!.replace(/ CT$/, '');
      await slot.click();
      await expect(message).toHaveValue(new RegExp(
        `^Hi, I'm looking for tutoring in .+, hope this time works ${time} CT on \\w{3}, \\w{3} \\d{1,2}\\.$`,
      ));
    } else {
      await expect(message).toHaveValue(/^Hey, I'm .+! I'd love your help preparing for an upcoming .+ exam/);
    }
    const drafted = await message.inputValue();
    await message.fill('I have a few specific questions.');
    await page.getByText('General', { exact: true }).click();
    await expect(message).toHaveValue('I have a few specific questions.');
    await page.getByRole('button', { name: 'Reset to template' }).click();
    await expect(message).toHaveValue(hasPreviousBooking ? drafted : /^Hey, I'm .+! Looking forward to working through .+ with you\.$/);
  });
}

test('checkout exposes the cancellation policy disclosure state', async ({ page }) => {
  await openCheckout(page);
  const policy = page.getByRole('button', { name: /View policy/ });
  await expect(policy).toHaveAttribute('aria-expanded', 'false');
  await policy.click();
  await expect(page.getByRole('button', { name: /Hide/ }).filter({ visible: true })).toHaveAttribute('aria-expanded', 'true');
  await onScreen(page, 'Full refund');
});

test('students can select a rating and session outcome with the keyboard', async ({ page }) => {
  const bookingId = '11111111-1111-4111-8111-111111111111';
  const tutorId = '22222222-2222-4222-8222-222222222222';
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/bookings') && url.searchParams.has('student_id') &&
      url.searchParams.get('status') === 'in.(confirmed,completed,cancelled,no_show)',
    (route) => route.fulfill({ json: [{
      id: bookingId, tutor_id: tutorId, subject: 'MGT 300', scheduled_at: new Date(Date.now() - 86_400_000).toISOString(),
      duration_minutes: 60, session_type: 'in_person', status: 'completed',
    }] }),
  );
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/tutor_public_profiles') && url.searchParams.get('id') === `eq.${tutorId}`,
    (route) => route.fulfill({ json: [{ id: tutorId, first_name: 'Sara', last_name: 'Williams', hourly_rate: 25 }] }),
  );
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/rpc/my_rated_booking_ids'),
    (route) => route.fulfill({ json: [] }),
  );

  await signIn(page, STUDENT);
  await page.getByRole('link', { name: 'Sessions' }).click();
  await page.getByRole('tab', { name: 'Past' }).click();
  await page.getByRole('button', { name: 'Rate session' }).click();

  const stars = page.getByRole('radiogroup', { name: 'Session rating' });
  const first = stars.getByRole('radio', { name: '1 star, Poor' });
  const last = stars.getByRole('radio', { name: '5 stars, Excellent' });
  await expect(stars.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(stars.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(first).toHaveAttribute('tabindex', '0');
  await first.focus();
  for (const shortcut of [
    { key: 'ArrowLeft', altKey: true },
    { key: 'ArrowRight', ctrlKey: true },
    { key: ' ', metaKey: true },
    { key: 'ArrowDown', shiftKey: true },
  ]) {
    const uncanceled = await first.evaluate((radio, key) =>
      radio.dispatchEvent(new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true })),
    shortcut);
    expect(uncanceled).toBe(true);
    await expect(first).toBeFocused();
    await expect(stars.getByRole('radio', { checked: true })).toHaveCount(0);
  }
  await page.keyboard.press('Control+Enter');
  await expect(first).toBeFocused();
  await expect(stars.getByRole('radio', { checked: true })).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute('aria-checked', 'true');
  await expect(last).toHaveAttribute('tabindex', '0');
  await expect(first).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowRight');
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-checked', 'true');

  const outcome = page.getByRole('radiogroup', { name: 'Did this session happen as expected?' });
  const yes = outcome.getByRole('radio', { name: 'Yes' });
  const no = outcome.getByRole('radio', { name: 'No' });
  await expect(outcome.getByRole('radio', { checked: true })).toHaveCount(0);
  await expect(outcome.locator('[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.getByPlaceholder(/^What stood out/)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(yes).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(yes).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(no).toBeFocused();
  await expect(no).toHaveAttribute('aria-checked', 'true');
  await expect(no).toHaveAttribute('tabindex', '0');
  await expect(yes).toHaveAttribute('tabindex', '-1');
  await expect(page.getByRole('button', { name: 'Submit & open dispute' })).toBeEnabled();
  await page.keyboard.press('ArrowUp');
  await expect(yes).toBeFocused();
  await expect(yes).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', { name: 'Submit rating' })).toBeEnabled();
});

test('book a session, the tutor accepts, and they chat', async ({ page, browser }) => {
  await openCheckout(page);
  await page.getByRole('button', { name: /^(Confirm & pay|Save card & request|Confirm booking)/ }).click();
  if (process.env.E2E_STRIPE === '1') await payWithTestCard(page);
  await expect(page.getByText('Session request sent')).toBeVisible({ timeout: 30_000 });

  // Sara accepts in her own browser; accepting opens the conversation with the student.
  const { baseURL, viewport } = test.info().project.use;
  const tutorContext = await browser.newContext({ baseURL, viewport });
  const tutor = await tutorContext.newPage();
  const tutorSubscribed = watchMessageSubscription(tutor);
  await tutor.clock.install();
  await signIn(tutor, TUTOR);
  await viewAsTutor(tutor);
  const accept = tutor.getByRole('button', { name: 'Accept', exact: true }).first();
  await expect(accept).toBeVisible();
  const staleBookings = tutor.getByText('Could not refresh sessions. The sessions and requests shown may be out of date.');
  await failNextResponse(tutor, /\/rest\/v1\/bookings\?.*status=in\..*tutor_id=eq\./);
  await tutor.clock.fastForward(30_000);
  await expect(staleBookings).toBeVisible();
  await expect(accept).toBeVisible();
  await tutor.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(staleBookings).toBeHidden();
  await failNextResponse(tutor, '**/rest/v1/messages?*');
  await accept.click();
  await expect(tutor).toHaveURL(/\/chat_tutor/);
  await onScreen(tutor, 'Could not load this chat');
  await expect(tutor.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await expect(tutor.getByRole('button', { name: 'Attach', exact: true })).toBeDisabled();
  await expect(tutor.getByRole('textbox', { name: 'Message', exact: true })).not.toBeEditable();
  await tutor.getByRole('button', { name: 'Try again' }).click();

  const hello = `Got your request, see you then (${Date.now()})`;
  await tutor.getByPlaceholder(/^Message /).fill(hello);
  await tutor.getByLabel('Send').filter({ visible: true }).click();
  await onScreen(tutor, hello);

  await page.getByRole('link', { name: 'Chats' }).click();
  const conversation = (url: URL) => url.pathname.endsWith('/rest/v1/conversations') && url.searchParams.has('tutor_id') && url.searchParams.has('student_id');
  await page.route(conversation, (route) => route.abort());
  await page.getByRole('button', { name: /^Sara/ }).first().click();
  await onScreen(page, 'Couldn’t load this conversation.');
  const composer = page.getByPlaceholder(/^Message Sara/);
  const send = page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true });
  const draft = 'Thanks!';
  await composer.fill(draft);
  await expect(send).toBeDisabled();
  await page.unroute(conversation);
  let releaseMessages!: () => void;
  const holdMessages = new Promise<void>((resolve) => { releaseMessages = resolve; });
  let markMessagesRequested!: () => void;
  const messagesRequested = new Promise<void>((resolve) => { markMessagesRequested = resolve; });
  await page.route(
    (url) => url.pathname.endsWith('/rest/v1/messages') && url.searchParams.get('order') === 'created_at.asc' &&
      url.searchParams.has('conversation_id'),
    async (route) => {
      markMessagesRequested();
      await holdMessages;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await onScreen(page, 'Loading conversation…');
    await messagesRequested;
    await expect(composer).toHaveValue(draft);
    await expect(send).toBeDisabled();
  } finally {
    releaseMessages();
  }
  await onScreen(page, hello);
  await expect(composer).toHaveValue(draft);
  await expect(send).toBeEnabled();
  await expect.poll(tutorSubscribed, { message: 'Tutor is subscribed to live messages' }).toBe(true);
  const reply = `Thanks! (${Date.now()})`;
  await page.getByPlaceholder(/^Message Sara/).fill(reply);
  await page.getByLabel('Send').filter({ visible: true }).click();
  await onScreen(page, reply);

  // Arrives live over Realtime; no reload.
  await onScreen(tutor, reply, 30_000);
  await tutorContext.close();
});

test('tutor availability retries the profile lookup before loading saved hours', async ({ page }) => {
  await signIn(page, TUTOR);
  const identityUrl = /\/rest\/v1\/users\?.*user_roles/;
  await page.route(identityUrl, (route) => route.fulfill({
    status: 400,
    headers: { 'access-control-allow-origin': '*' },
    json: { message: 'Test profile lookup failed' },
  }));
  await page.goto('/edit_availability?day=Mon');
  await onScreen(page, 'Could not load your availability');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.unroute(identityUrl);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '2 PM to 2:30 PM on Mon' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', { name: '2:30 PM to 3 PM on Mon' })).toHaveAttribute('aria-selected', 'true');
});

test('tutor editors only enable saving after their existing data loads', async ({ page }) => {
  await signIn(page, TUTOR);
  await viewAsTutor(page);
  await Promise.all([
    page.waitForResponse((response) => response.url().includes('/rest/v1/tutor_availability?') && response.ok()),
    page.getByRole('link', { name: 'Calendar' }).click(),
  ]);
  await page.getByText('Mon', { exact: true }).filter({ visible: true }).click();
  const morningRow = page.getByText(/^8:00 AM(?: CT)?$/).filter({ visible: true }).locator('..');
  await expect(morningRow.getByText('Closed', { exact: true })).toBeVisible();
  let savedHours: unknown;
  await page.route('**/rest/v1/tutor_availability*', async (route) => {
    switch (route.request().method()) {
      case 'DELETE':
        await route.fulfill({ status: 204 });
        break;
      case 'POST':
        savedHours = route.request().postDataJSON();
        await route.fulfill({ status: 201 });
        break;
      default:
        if (savedHours) await route.fulfill({ json: savedHours });
        else await route.fallback();
    }
  });
  await failNextResponse(page, '**/rest/v1/tutor_availability?*');
  await page.getByRole('button', { name: 'Edit availability', exact: true }).click();
  await onScreen(page, 'Could not load your availability');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '2 PM to 2:30 PM on Mon' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '8 AM to 8:30 AM on Mon' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  const savedAlert = page.getByRole('alert').filter({ hasText: 'Availability saved' });
  await savedAlert.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page).toHaveURL(/\/tutor_calendar/);
  await expect(morningRow.getByText('Available', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Profile' }).click();
  await failNextResponse(page, /\/rest\/v1\/tutor_public_profiles\?/);
  await page.getByRole('button', { name: /^Edit tutor profile/ }).click();
  await onScreen(page, 'Could not load your tutor profile');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByRole('button', { name: 'Try again' }).click();
  await onScreen(page, 'Display name shown to students');
  await expect(page.getByRole('textbox').filter({ visible: true })).toHaveCount(1);
  await expect(page.getByPlaceholder('Write a short intro')).toBeEditable();
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeEnabled();
});

test('tutor payout status can be retried without opening Stripe', async ({ page }) => {
  await signIn(page, TUTOR);
  await viewAsTutor(page);
  await failNextResponse(page, '**/functions/v1/connect-status');
  await page.getByRole('link', { name: 'Profile' }).click();
  const popups: Page[] = [];
  const onboardingRequests: string[] = [];
  page.on('popup', (popup) => popups.push(popup));
  page.on('request', (request) => {
    if (request.url().includes('/functions/v1/connect-onboarding-link')) onboardingRequests.push(request.url());
  });
  await page.getByRole('button', { name: /Payout account, Could not check status/ }).click();
  await expect(page.getByRole('button', { name: /^Payout account, (Connected|Details submitted|Setup incomplete|Not connected)/ })).toBeVisible();
  await expect(page).toHaveURL(/\/tutor_profile/);
  expect(popups).toHaveLength(0);
  expect(onboardingRequests).toHaveLength(0);
});
