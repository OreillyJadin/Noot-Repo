export const PULL_THRESHOLD = 64;
export const MIN_REFRESH_MS = 550;

export function pullProgress(offsetY: number, threshold = PULL_THRESHOLD): number {
  return Math.min(1, Math.max(0, -offsetY / threshold));
}

export function arcDashOffset(progress: number, circumference: number): number {
  return (1 - progress) * circumference;
}
