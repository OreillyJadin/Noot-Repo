import React from 'react';

type DailyPopup = { opener: unknown; location: { replace: (url: string) => void } };

export function openDailyInBrowser(url: string, openTab: () => DailyPopup | null = () => window.open('', '_blank')) {
  const tab = openTab();
  if (!tab) throw new Error('Could not open the browser.');
  tab.opener = null;
  tab.location.replace(url);
}

export function DailyCallPanel({ url, onError }: { url: string; onError: () => void }) {
  return (
    <iframe
      title="Daily video call"
      src={url}
      allow="camera; microphone; autoplay; fullscreen; display-capture"
      allowFullScreen
      referrerPolicy="no-referrer"
      onError={onError}
      style={{ flex: 1, width: '100%', height: '100%', border: 0 }}
    />
  );
}
