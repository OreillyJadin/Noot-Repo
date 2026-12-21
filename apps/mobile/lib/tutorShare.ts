import { create } from 'qrcode';

const APP_URL = 'https://app.trynoot.com';

export function tutorProfileUrl(tutorId: string): string {
  return `${APP_URL}/tutor/${encodeURIComponent(tutorId)}`;
}

export function tutorDeepLinkUrl(tutorId: string): string {
  return `noot://tutor/${encodeURIComponent(tutorId)}`;
}

export function tutorShareMessage(name: string, tutorId: string): string {
  return `Check out ${name} on noot: ${tutorProfileUrl(tutorId)}`;
}

export function qrSvgPath(value: string): { size: number; path: string } {
  const { modules } = create(value, { errorCorrectionLevel: 'M' });
  const quietZone = 4;
  let path = '';
  for (let y = 0; y < modules.size; y++) {
    for (let x = 0; x < modules.size; x++) {
      if (modules.get(y, x)) path += `M${x + quietZone} ${y + quietZone}h1v1h-1z`;
    }
  }
  return { size: modules.size + 2 * quietZone, path };
}
