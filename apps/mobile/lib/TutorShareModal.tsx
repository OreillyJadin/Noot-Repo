import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { Avatar, Button, H2, Ic, useTheme } from '@noot/ui';
import { qrSvgPath, tutorProfileUrl, tutorShareMessage } from './tutorShare';

type TutorShareModalProps = {
  visible: boolean;
  onClose: () => void;
  tutor: { id: string; name: string; subtitle?: string; avatarUrl?: string | null };
};

export function TutorShareModal({ visible, onClose, tutor }: TutorShareModalProps) {
  const t = useTheme();
  const url = tutorProfileUrl(tutor.id);
  const qr = useMemo(() => (visible ? qrSvgPath(url) : null), [url, visible]);
  const qrPixels = qr ? qr.size * Math.floor(200 / qr.size) : 0;
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const close = () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
    setCopied(false);
    onClose();
  };

  const copyLink = async () => {
    try {
      if (!await Clipboard.setStringAsync(url)) throw new Error('Copy failed');
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      Alert.alert('Could not copy the link', 'You can select and copy the link above.');
    }
  };

  const shareLink = async () => {
    const message = tutorShareMessage(tutor.name, tutor.id);
    if (Platform.OS === 'web') {
      try {
        if (typeof navigator.share === 'function') {
          await navigator.share({ text: `Check out ${tutor.name} on noot`, url });
          return;
        }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
      await copyLink();
      return;
    }
    try {
      await Share.share({ message });
    } catch {
      Alert.alert('Could not share the link', 'Try copying the link instead.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
        <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: t.surface }]}>
          <ScrollView contentContainerStyle={styles.content} bounces={false}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close share profile" onPress={close} style={styles.close}>
              <Ic name="x" color={t.text2} />
            </Pressable>
            <Avatar size={48} label={tutor.name[0]} uri={tutor.avatarUrl} />
            <H2 style={styles.center}>{tutor.name}</H2>
            {tutor.subtitle ? <Text style={[styles.center, { color: t.text2 }]}>{tutor.subtitle}</Text> : null}
            {qr ? (
              <View style={styles.qr} accessible accessibilityLabel={`QR code for ${tutor.name}'s tutor profile`}>
                <Svg width={qrPixels} height={qrPixels} viewBox={`0 0 ${qr.size} ${qr.size}`}>
                  <Path d={qr.path} fill="#111111" />
                </Svg>
              </View>
            ) : null}
            <Text selectable style={[styles.center, { color: t.text2 }]}>{url}</Text>
            <View style={styles.actions}>
              <Button label="Share link" onPress={shareLink} />
              <Button label={copied ? 'Copied' : 'Copy link'} kind="secondary" onPress={copyLink} />
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, backgroundColor: '#0008' },
  panel: { width: '100%', maxWidth: 380, maxHeight: '100%', borderRadius: 24, overflow: 'hidden' },
  content: { padding: 20, alignItems: 'center', gap: 10 },
  close: { position: 'absolute', top: 6, right: 6, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  qr: { backgroundColor: '#FFFFFF', borderRadius: 16, overflow: 'hidden' },
  actions: { width: '100%', gap: 8, marginTop: 4 },
});
