// M1 Chat (Student view) — ported from screens-chat.jsx (Chat, perspective="student").
// Full conversation thread with a tutor: text + image/file attachments.
// Wired to @noot/core messaging: the conversation with booking.tutor is
// loaded/created on mount, messages are fetched + streamed live, and the
// composer sends text and/or attachments through the API.
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  TextInput,
  Pressable,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ic, Avatar, Button, useTheme, type IconName } from '@noot/ui';
import { api, auth, type Message as ApiMessage, type OutgoingAttachment } from '@noot/core';
import { useApp } from '../lib/store';
import { NoSession } from '../lib/NoSession';
import { pickAndUploadChatAttachment } from '../lib/chatAttachments';
import { ChatAttachmentView } from '../lib/ChatAttachment';
import { useAttachmentUrls } from '../lib/useAttachmentUrls';
import { separatorLabel } from '../lib/chatTime';
import { openSafetyMenu, reportMessage } from '../lib/moderation';
import { errText } from '../lib/errText';
import { VerifiedBadge, VERIFIED_EXPLAINER } from '../lib/VerifiedBadge';

type Who = 'student' | 'tutor';
type AttachKind = 'image' | 'file';

interface Attachment {
  name: string;
  kind: AttachKind;
  size?: number;
  /** Key in the private bucket; resolved to a signed URL for display. */
  storagePath: string;
}

interface Message {
  id: string;
  who: Who;
  text?: string;
  attach?: Attachment[];
  createdAt: string;
}

// @noot/core Message → the local bubble shape. `mineWho`/`otherWho` place the
// bubble on the correct side by comparing the sender to the signed-in user.
function toLocal(m: ApiMessage, uid: string | null, mineWho: Who, otherWho: Who): Message {
  return {
    id: m.id,
    who: m.senderId === uid ? mineWho : otherWho,
    // '' for an attachment-only message — Bubble skips the text bubble entirely.
    text: m.content || undefined,
    attach: m.attachments?.map((a) => ({
      name: a.filename,
      kind: a.kind,
      size: a.sizeBytes ?? undefined,
      storagePath: a.storagePath,
    })),
    createdAt: m.createdAt,
  };
}

/** Staged (uploaded, not yet sent) attachment → the local chip shape. */
function stagedToLocal(a: OutgoingAttachment): Attachment {
  return { name: a.filename, kind: a.kind, size: a.sizeBytes, storagePath: a.storagePath };
}

export default function Chat() {
  const { booking } = useApp();
  if (!booking.tutor) {
    return <NoSession title="No conversation yet" subtitle="Open a chat from one of your sessions or a tutor's profile." />;
  }
  return <ChatInner key={booking.tutor.id} />;
}

function ChatInner() {
  const t = useTheme();
  const router = useRouter();
  const { booking } = useApp();
  const perspective: Who = 'student';

  // Counterpart tutor comes from the booking draft (set by sessions/b5/home before navigating here).
  const tutor = booking.tutor!;
  const tutorId = tutor.id;
  const other = tutor.name;
  const otherSub = `${tutor.year} · ${tutor.major}`;

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState<OutgoingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [connection, setConnection] = useState<
    { status: 'loading' | 'error' } | { status: 'ready'; id: string; uid: string | null }
  >({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const convId = connection.status === 'ready' ? connection.id : null;
  // Blocking is symmetric and enforced by RLS (0028); this only drives the UI so the composer
  // explains itself instead of failing on send.
  const [blocked, setBlocked] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  // Every attachment on screen (sent + staged) needs a signed URL — the bucket is private.
  const urls = useAttachmentUrls([
    ...messages.flatMap((m) => m.attach?.map((a) => a.storagePath) ?? []),
    ...pending.map((a) => a.storagePath),
  ]);

  // Load/create the conversation, fetch its messages, and stream live ones.
  useEffect(() => {
    let active = true;
    let unsub = () => {};
    (async () => {
      try {
        const me = await auth.getSessionUserId();
        const conv = await api.chat.getOrCreateConversation(tutorId);
        if (!active) return;
        api.moderation.isBlocked(tutorId).then((b) => { if (active) setBlocked(b); }).catch(() => {});
        const initial = await api.chat.listMessages(conv.id);
        if (!active) return;
        setMessages(initial.map((m) => toLocal(m, me, 'student', 'tutor')));
        unsub = api.chat.subscribe(conv.id, (m) =>
          setMessages((prev) =>
            prev.some((p) => p.id === m.id) ? prev : [...prev, toLocal(m, me, 'student', 'tutor')],
          ),
        );
        setConnection({ status: 'ready', id: conv.id, uid: me });
      } catch {
        if (active) setConnection({ status: 'error' });
      }
    })();
    return () => {
      active = false;
      unsub();
    };
  }, [attempt, tutorId]);

  const retry = () => {
    setConnection({ status: 'loading' });
    setAttempt((n) => n + 1);
  };
  const canAttach = !!convId && !uploading && !blocked && !sending;
  const canSend = canAttach && (draft.trim().length > 0 || pending.length > 0);

  const addAttachment = async () => {
    if (!convId || !canAttach) return;
    setUploading(true);
    try {
      const uploaded = await pickAndUploadChatAttachment(convId);
      if (uploaded) setPending((p) => [...p, uploaded]);
    } finally {
      setUploading(false);
    }
  };

  const removePending = (i: number) => setPending((p) => p.filter((_, j) => j !== i));

  const send = async () => {
    if (connection.status !== 'ready' || !canSend) return;
    const text = draft.trim();
    const attachments = pending;
    setSending(true);
    try {
      const created = await api.chat.sendMessage(connection.id, text, attachments);
      setDraft('');
      setPending([]);
      // Append optimistically; the live subscription guards against a duplicate.
      setMessages((prev) =>
        prev.some((p) => p.id === created.id) ? prev : [...prev, toLocal(created, connection.uid, 'student', 'tutor')],
      );
    } catch (e) {
      Alert.alert('Message not sent', errText(e, 'Please try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: t.bg }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={8}
      >
        <View style={styles.nav}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Go back" style={styles.navSide}>
            <Ic name="back" size={24} color={t.accent} strokeWidth={2.4} />
          </Pressable>
          <View style={styles.navCenter}>
            <Avatar size={34} label={other[0]} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.navNameRow}>
                <Text numberOfLines={1} style={[styles.navName, { color: t.text, flexShrink: 1 }]}>{other}</Text>
                <VerifiedBadge verified={tutor.verified} compact />
              </View>
              <Text numberOfLines={1} style={[styles.navSub, { color: t.text3 }]}>{otherSub}</Text>
            </View>
          </View>
          <Pressable
            onPress={() => void openSafetyMenu(tutorId, other, () => setBlocked(true))}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Report or block this person"
            style={[styles.navSide, styles.navSideEnd]}
          >
            <Ic name="shield" size={20} color={t.text2} strokeWidth={1.8} />
          </Pressable>
        </View>

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.thread}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {connection.status === 'ready' ? (
            <Text style={[styles.threadHint, { color: t.text3 }]}>
              This is your full conversation with {other.split(' ')[0]}. Touch and hold a received message to report it.
            </Text>
          ) : (
            <View style={styles.connectionStatus}>
              <Text accessibilityLiveRegion="polite" style={[styles.threadHint, { color: t.text2 }]}>
                {connection.status === 'loading' ? 'Loading conversation…' : 'Couldn’t load this conversation.'}
              </Text>
              {connection.status === 'error' ? <Button label="Try again" kind="secondary" size="sm" onPress={retry} /> : null}
            </View>
          )}

          {messages.map((m, i) => {
            const mine = m.who === perspective;
            const label = separatorLabel(m.createdAt, messages[i - 1]?.createdAt);
            return (
              <React.Fragment key={m.id}>
                {label && <Text style={[styles.timeLabel, { color: t.text3 }]}>{label}</Text>}
                <Bubble mine={mine} m={m} urls={urls} onReport={() => void reportMessage(m.id)} />
              </React.Fragment>
            );
          })}

          {pending.length > 0 && (
            <View style={styles.pendingRow}>
              {pending.map((a, i) => (
                <AttachChip
                  key={a.storagePath}
                  a={stagedToLocal(a)}
                  url={urls[a.storagePath]}
                  onRemove={() => { if (!sending) removePending(i); }}
                />
              ))}
            </View>
          )}
        </ScrollView>

        <View style={[styles.composer, { backgroundColor: t.surface, borderTopColor: t.border }]}>
          <Pressable
            onPress={addAttachment}
            disabled={!canAttach}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canAttach }}
            accessibilityLabel="Attach"
            style={[styles.roundBtn, { backgroundColor: t.surface2, opacity: canAttach || uploading ? 1 : 0.5 }]}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={t.text2} />
            ) : (
              <Ic name="clip" size={20} color={t.text2} strokeWidth={1.8} />
            )}
          </Pressable>

          <View style={[styles.inputWrap, { backgroundColor: t.bg, borderColor: t.borderStrong }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              editable={!blocked && !sending}
              placeholder={blocked ? 'You can’t message this person' : `Message ${other.split(' ')[0]}…`}
              placeholderTextColor={t.text3}
              multiline
              style={[styles.input, { color: t.text }]}
            />
          </View>

          <Pressable
            onPress={send}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSend }}
            accessibilityLabel="Send"
            style={[styles.roundBtn, { backgroundColor: canSend ? t.accent : t.surface2 }]}
          >
            <Ic name="send" size={19} color={canSend ? t.onAccent : t.text3} strokeWidth={1.9} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({
  mine,
  m,
  urls,
  onReport,
}: {
  mine: boolean;
  m: Message;
  urls: Record<string, string>;
  onReport: () => void;
}) {
  const t = useTheme();
  return (
    // Long-press to report — Guideline 1.2 wants a route to report the CONTENT, not just the
    // person. Own messages are excluded: reporting yourself is noise in the queue.
    <Pressable
      onLongPress={mine ? undefined : onReport}
      delayLongPress={400}
      accessibilityHint={mine ? undefined : 'Long press to report this message'}
      style={[styles.bubbleWrap, { alignSelf: mine ? 'flex-end' : 'flex-start', alignItems: mine ? 'flex-end' : 'flex-start' }]}
    >
      {m.attach?.map((a, i) => (
        <ChatAttachmentView
          key={i}
          attachment={a}
          mine={mine}
          url={urls[a.storagePath]}
          onLongPress={mine ? undefined : onReport}
        />
      ))}
      {m.text ? (
        <View
          style={[
            styles.bubble,
            mine
              ? { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomLeftRadius: 16, borderBottomRightRadius: 4, backgroundColor: t.accent }
              : { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomLeftRadius: 4, borderBottomRightRadius: 16, backgroundColor: t.surface2 },
          ]}
        >
          <Text style={{ color: mine ? t.onAccent : t.text, fontSize: 15, lineHeight: 21 }}>{m.text}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

// Staged attachment chip (uploaded, not yet sent), with a remove button.
function AttachChip({ a, url, onRemove }: { a: Attachment; url?: string; onRemove: () => void }) {
  const t = useTheme();
  const iconName: IconName = a.kind === 'image' ? 'image' : 'doc';
  return (
    <View style={[styles.attachChip, { backgroundColor: t.surface2, borderColor: t.border }]}>
      {a.kind === 'image' && url ? (
        <Image source={{ uri: url }} style={styles.attachChipThumb} resizeMode="cover" />
      ) : (
        <Ic name={iconName} size={17} color={t.accent} strokeWidth={1.7} />
      )}
      <Text numberOfLines={1} style={[styles.attachChipName, { color: t.text }]}>{a.name}</Text>
      <Pressable onPress={onRemove} accessibilityLabel="Remove" style={styles.removeBtn}>
        <Ic name="x" size={11} color="#fff" strokeWidth={2.6} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  navNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 8, paddingVertical: 6, gap: 4 },
  navSide: { width: 48, justifyContent: 'center' },
  navSideEnd: { alignItems: 'flex-end' },
  navCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  navName: { fontSize: 15, fontWeight: '700', lineHeight: 18 },
  navSub: { fontSize: 11.5 },

  thread: { flexGrow: 1, padding: 16, paddingTop: 14, paddingBottom: 8, gap: 8 },
  connectionStatus: { alignItems: 'center', gap: 4, paddingVertical: 12 },
  threadHint: { textAlign: 'center', fontSize: 11.5, marginBottom: 6 },
  timeLabel: { textAlign: 'center', fontSize: 11, marginTop: 8, marginBottom: 2 },

  bubbleWrap: { maxWidth: '80%', gap: 5 },
  bubble: { paddingHorizontal: 13, paddingVertical: 9 },

  pendingRow: { alignSelf: 'flex-end', flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end', maxWidth: '80%' },
  attachChip: { position: 'relative', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  attachChipName: { fontSize: 12.5, maxWidth: 110 },
  attachChipThumb: { width: 22, height: 22, borderRadius: 5 },
  removeBtn: { position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },

  composer: { flexShrink: 0, flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12, borderTopWidth: 1 },
  roundBtn: { flexShrink: 0, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flex: 1, minHeight: 40, maxHeight: 110, borderWidth: 1.5, borderRadius: 22, paddingHorizontal: 14, paddingVertical: 2, justifyContent: 'center' },
  input: { fontSize: 15, lineHeight: 20, paddingVertical: 8, maxHeight: 100 },
});
