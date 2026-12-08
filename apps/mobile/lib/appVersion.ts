export function versionLabel(
  appVersion: string | null | undefined,
  buildNumber: string | null | undefined,
): string {
  const version = (appVersion ?? '').trim();
  const build = (buildNumber ?? '').trim();
  if (!version) return build ? `build ${build}` : 'dev';
  return build ? `v${version} (${build})` : `v${version}`;
}
