import { Platform, useWindowDimensions } from 'react-native';

/** Columns and card details switch together once the workspace has enough room. */
export function useDesktopLayout(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= 1100;
}
