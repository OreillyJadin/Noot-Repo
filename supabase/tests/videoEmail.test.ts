import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendComputerEmail } from '../functions/_shared/video-email.ts';

const url = 'https://project.supabase.co/functions/v1/j?c=Test0123456789abcdefgh';
const banner = 'https://project.supabase.co/storage/v1/object/public/email-assets/noot-banner.png';

test('Resend receives a private short link only for the supplied address; provider failure rejects', async () => {
  const email = 'participant@example.com';
  await sendComputerEmail('test-key', email, url, banner, 'noot-abcd1234', async (input, init) => {
    assert.equal(input, 'https://api.resend.com/emails');
    assert.equal(init?.method, 'POST');
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body.to, [email]);
    assert.match(body.text, /\/functions\/v1\/j\?c=/);
    assert.doesNotMatch(body.text, /daily\.co|[?&]t=/);
    return new Response(null, { status: 200 });
  });
  await assert.rejects(
    sendComputerEmail('test-key', email, url, banner, 'noot-abcd1234', async () => new Response(null, { status: 429 })),
    /not accepted/,
  );
});
