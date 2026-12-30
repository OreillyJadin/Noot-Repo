// Chats — the conversation list for both roles. A 1:1 thread is created when the tutor
// accepts a request. Tapping an existing row opens the thread for either participant.
import React, { useCallback, useRef, useState } from 'react';
import { Alert, View, Text, StyleSheet, type ScrollView } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Screen, Body, BandHeader, Avatar, Badge, TabBar, EmptyState, Skeleton, ListSection, useTheme, useLargeText } from '@noot/ui';
import { api, auth } from '@noot/core';
import type { Booking, ConversationSummary } from '@noot/core';
import { useTabNav } from '../lib/useTabNav';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import { useApp } from '../lib/store';
import { toTutor, type Tutor } from '../lib/data';
import { draftFromBooking, blankSessionFields } from '../lib/bookingDraft';
import { errText } from '../lib/errText';
import { SwipeableChatRow } from '../lib/SwipeableChatRow';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Short list timestamp: clock time today, "Yesterday", then "Oct 4". */
function listTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Display name for the person on the other end of the thread. */
function counterpartName(c: ConversationSummary): string {
  const name = `${c.counterpart.firstName} ${c.counterpart.lastName}`.trim();
  return name || (c.side === 'student' ? 'Your tutor' : 'Student');
}

/** A Tutor the chat screen can render when the full profile can't be fetched. */
function fallbackTutor(c: ConversationSummary): Tutor {
  return {
    id: c.counterpart.id,
    name: counterpartName(c),
    year: '',
    major: '',
    sessions: 0,
    rate: 0,
    verified: false,
    verifiedGrade: '',
    responseRate: null,
    responseMinutes: null,
    avatarUrl: null,
    next: 0,
    nextLabel: '',
    bio: '',
    courses: [['', '', 0, 0, false]],
  };
}

function newestFirst(a: ConversationSummary, b: ConversationSummary): number {
  return Date.parse(b.lastMessage?.createdAt ?? b.createdAt) -
    Date.parse(a.lastMessage?.createdAt ?? a.createdAt);
}

export default function Chats() {
  const large = useLargeText();
  const { reloadKey, onRefresh } = usePullToRefresh();
  const t = useTheme();
  const router = useRouter();
  const { patchBooking, role } = useApp();

  const [rows, setRows] = useState<ConversationSummary[]>([]);
  const [uid, setUid] = useState<string | null>(null);
  // Latest upcoming booking per counterpart — drives the pending-state badges and
  // gives the opened thread its session context.
  const [bookingBy, setBookingBy] = useState<Record<string, Booking>>({});
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState<string | null>(null);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [swipingRowId, setSwipingRowId] = useState<string | null>(null);
  const activeSwipeRow = useRef<string | null>(null);
  const [clearRevision, setClearRevision] = useState(0);
  const listRevision = useRef(0);
  const clearing = useRef(new Set<string>());

  // Reload on every focus — a thread pushed on top can change the pair's state
  // (new messages, an accepted request) and the list must not come back stale.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      Promise.all([
        api.chat.listConversations(),
        api.listUpcoming().catch(() => [] as Booking[]),
        auth.getSessionUserId().catch(() => null),
      ])
        .then(([convos, bookings, me]) => {
          if (!active || clearRevision !== listRevision.current) return;
          const byOther: Record<string, Booking> = {};
          for (const b of bookings) {
            const other = b.studentId === me ? b.tutorId : b.studentId;
            // listUpcoming is ascending by session time, so the first booking per
            // counterpart is the next one; a pending request outranks a confirmed
            // session since it's the state that still needs someone's response.
            const cur = byOther[other];
            if (!cur || (cur.status !== 'pending' && b.status === 'pending')) byOther[other] = b;
          }
          const sorted = convos.filter((c) => !clearing.current.has(c.id)).sort(newestFirst);
          setUid(me);
          setBookingBy(byOther);
          setRows(sorted);
        })
        .catch(() => { /* no session / offline → empty state */ })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    // reloadKey retriggers the focus callback after pull-to-refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reloadKey, clearRevision]),
  );

  const clear = async (c: ConversationSummary) => {
    if (clearing.current.has(c.id)) return;
    clearing.current.add(c.id);
    setOpenRowId((id) => id === c.id ? null : id);
    setRows((current) => current.filter((row) => row.id !== c.id));
    try {
      await api.chat.clearConversation(c.id);
    } catch (err) {
      setRows((current) => current.some((row) => row.id === c.id) ? current : [...current, c].sort(newestFirst));
      Alert.alert('Could not clear chat', errText(err, 'Please try again.'));
    } finally {
      clearing.current.delete(c.id);
      listRevision.current += 1;
      setClearRevision(listRevision.current);
    }
  };

  const open = async (c: ConversationSummary) => {
    if (opening) return;
    setOpening(c.id);
    try {
      const booking = bookingBy[c.counterpart.id];
      const session = booking ? draftFromBooking(booking) : {};
      if (c.side === 'student') {
        let tutor: Tutor | null = null;
        try {
          const summary = await api.tutors.getById(c.counterpart.id);
          if (summary) tutor = toTutor(summary);
        } catch { /* fallback below */ }
        patchBooking({
          ...blankSessionFields(),
          tutor: tutor ?? fallbackTutor(c),
          tutorId: c.counterpart.id,
          ...session,
        });
        router.push('/chat');
      } else {
        patchBooking({ ...blankSessionFields(), studentId: c.counterpart.id, ...session });
        router.push('/chat_tutor');
      }
    } finally {
      setOpening(null);
    }
  };

  const scrollRef = useRef<ScrollView>(null);
  const { active, onTab } = useTabNav({ scrollRef });

  return (
    <Screen>
      <Body
        ref={scrollRef}
        onRefresh={onRefresh}
        refreshTint={t.onBand}
        pad={20}
        header={<BandHeader title="Chats" />}
        directionalLockEnabled
        scrollEnabled={swipingRowId === null}
        onScroll={() => { if (activeSwipeRow.current === null) setOpenRowId(null); }}
      >
        {loading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={72} radius={16} />
            <Skeleton height={72} radius={16} />
            <Skeleton height={72} radius={16} />
          </View>
        ) : rows.length === 0 ? (
          <EmptyState
            icon="chat"
            title="No chats yet"
            subtitle={
              role === 'tutor'
                ? 'When you accept a student request, your conversation shows up here.'
                : 'Your conversation shows up here after a tutor accepts your request.'
            }
            actionLabel={role === 'tutor' ? undefined : 'Find a tutor'}
            onAction={role === 'tutor' ? undefined : () => router.replace('/student_home')}
          />
        ) : (
          <ListSection label="Conversations">
            {rows.map((c) => {
              const name = counterpartName(c);
              const booking = bookingBy[c.counterpart.id];
              const pending = booking?.status === 'pending';
              const last = c.lastMessage;
              const mine = !!last && last.senderId === uid;
              const preview = last ? (last.content || 'Attachment') : 'No messages yet';
              const badgeLabel = pending
                ? c.side === 'student'
                  ? c.counterpart.firstName.trim()
                    ? `Awaiting ${c.counterpart.firstName.trim()}'s response`
                    : 'Awaiting response'
                  : 'New request'
                : '';
              const time = listTime(last?.createdAt ?? c.createdAt);
              return (
                <SwipeableChatRow
                  key={c.id}
                  onPress={() => void open(c)}
                  onClear={() => void clear(c)}
                  isOpen={openRowId === c.id}
                  onOpenChange={(open) => setOpenRowId((id) => open ? c.id : id === c.id ? null : id)}
                  onSwipeStateChange={(swiping) => {
                    const id = activeSwipeRow.current;
                    activeSwipeRow.current = swiping ? c.id : id === c.id ? null : id;
                    setSwipingRowId(activeSwipeRow.current);
                    if (swiping) setOpenRowId((id) => id === c.id ? id : null);
                  }}
                  accessibilityLabel={`${name}, ${mine ? 'You: ' : ''}${preview}${badgeLabel ? `, ${badgeLabel}` : ''}, ${time}`}
                  style={({ pressed }) => [styles.row, { backgroundColor: pressed ? t.surface2 : 'transparent' }]}
                >
                  <Avatar size={46} label={name.charAt(0)} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={[styles.rowHead, large && styles.rowHeadStacked]}>
                      <Text numberOfLines={large ? 2 : 1} style={[styles.name, { color: t.text }]}>{name}</Text>
                      <Text style={[styles.time, { color: t.text3 }]}>{time}</Text>
                    </View>
                    <Text numberOfLines={1} style={[styles.preview, { color: t.text3 }]}>
                      {mine ? `You: ${preview}` : preview}
                    </Text>
                    {badgeLabel ? (
                      <View style={styles.badgeRow}>
                        <Badge label={badgeLabel} tone="accentSoft" />
                      </View>
                    ) : null}
                  </View>
                </SwipeableChatRow>
              );
            })}
          </ListSection>
        )}
      </Body>
      <TabBar active={active} onTab={onTab} role={role} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12 },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  rowHeadStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  name: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  time: { fontSize: 12, flexShrink: 0 },
  preview: { fontSize: 13, marginTop: 2 },
  badgeRow: { flexDirection: 'row', marginTop: 8 },
});
