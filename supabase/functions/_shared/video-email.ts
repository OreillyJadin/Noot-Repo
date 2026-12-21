function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function formatComputerEmail(url: string, bannerUrl: string, roomName: string) {
  const paragraphs = [
    'Noot — Computer Screen-Share Access',
    'To join your Noot tutoring session and share your screen, please open the private link below on your computer. Your mic and camera start off to avoid echo.',
    url,
    `Meeting code: ${roomName.toUpperCase()}`,
    'This link is private to your Noot account and expires shortly after the session ends. Do not forward it.',
    '— Noot (trynoot.com)',
  ];
  const html = paragraphs.map((text, index) =>
    `<p>${index === 2 ? `<a href="${escapeHtml(url)}">Access your Noot tutoring session</a>` : escapeHtml(text)}</p>`).join('');
  return {
    subject: 'Your Noot computer screen-share link',
    text: paragraphs.join('\n\n'),
    html: `${html}<img src="${escapeHtml(bannerUrl)}" alt="Noot" width="600" height="200" style="display:block;width:100%;max-width:600px;height:auto;">`,
  };
}

export async function sendComputerEmail(
  apiKey: string, recipient: string, url: string, bannerUrl: string, roomName: string, send = fetch,
) {
  const response = await send('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Noot <support@trynoot.com>',
      to: [recipient],
      ...formatComputerEmail(url, bannerUrl, roomName),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Computer link email was not accepted');
}
