import React from 'react';
import { WebView } from 'react-native-webview';
import * as WebBrowser from 'expo-web-browser';
import { canNavigateDailyCall } from './videoSession';

export function openDailyInBrowser(url: string) {
  return WebBrowser.openBrowserAsync(url);
}

export function DailyCallPanel({ url, onError }: { url: string; onError: () => void }) {
  const origin = new URL(url).origin;
  return (
    <WebView
      source={{ uri: url }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(request) => canNavigateDailyCall(origin, request)}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="grantIfSameHostElseDeny"
      setSupportMultipleWindows={false}
      onError={onError}
      onHttpError={({ nativeEvent }) => { if (nativeEvent.url === url) onError(); }}
      onContentProcessDidTerminate={onError}
    />
  );
}
