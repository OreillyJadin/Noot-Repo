import React from 'react';

export function openDailyInBrowser(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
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
