const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function newVideoShareCode(): string {
  let code = '';
  while (code.length < 22) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      if (byte >= 248) continue;
      code += alphabet[byte % alphabet.length];
      if (code.length === 22) break;
    }
  }
  return code;
}

export function isVideoShareCode(code: string | null): code is string {
  return code !== null && /^[A-Za-z0-9]{22}$/.test(code);
}

export function dailyShareDestination(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && url.hostname.endsWith('.daily.co') &&
      !url.username && !url.password && !url.port && !url.hash &&
      /^\/noot-[a-z0-9]{8}$/.test(url.pathname) && !!url.searchParams.get('t')) {
      return url.href;
    }
  } catch { /* Invalid destination */ }
  return null;
}
