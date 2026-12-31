// The body of the invite screens: "Refer a friend" (/invite, everyone) and the ambassador
// Referrals tab (/ambassador_referrals). Each screen supplies its own header, scroll view
// and pull-to-refresh, and passes `reloadKey` to re-fetch.
//
// Everyone: your invite code, your Noot credit, and the people you invited with whether
// they've completed a qualifying session yet ($5 credit each when they do).
// Ambassadors also see their goals (ambassador_milestones) and cash-out, both of which only
// pay once the team has approved them; credit earned in the last 7 days can't be cashed out.
// Cash-outs are paid by Stripe transfer (0088), so an ambassador first sets up the same
// payout account tutors have (lib/payoutSetup), and sees each request's status below.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, Share, Alert, Platform, StyleSheet, useWindowDimensions, type TextStyle } from 'react-native';
import { Card, Badge, Avatar, Ic, Eyebrow, Skeleton, EmptyState, useTheme, useLargeText, TEXT_CAPS, type IconName } from '@noot/ui';
import { api, type Cashout, type Invite, type Milestone } from '@noot/core';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { useMe } from './useMe';
import { errText } from './errText';
import { openPayoutSetup } from './payoutSetup';
import { qrSvgPath, referralSignupUrl } from './tutorShare';

const CASHOUT_MIN_CENTS = 1000; // request_credit_cashout's minimum

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const cashoutStatusLabel = (cashout: Cashout) => cashout.status === 'paid'
  ? 'Sent to your payout account'
  : cashout.status === 'rejected'
    ? 'Returned to your credit'
    : cashout.payUnknownAt
      ? 'Payment being confirmed'
      : cashout.payingAt
        ? 'Sending to your payout account'
        : 'Waiting for the noot team';

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;

export function InviteView({
  reloadKey = 0,
  presentation = 'default',
}: {
  reloadKey?: number;
  presentation?: 'default' | 'referralsTab';
}) {
  const t = useTheme();
  const large = useLargeText();
  const { fontScale } = useWindowDimensions();
  const groupedPresentation = presentation === 'referralsTab';
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sectionLabel = (label: string, style?: TextStyle) =>
    groupedPresentation
      ? <Text style={[styles.sectionTitle, { color: t.text2 }, style]}>{label}</Text>
      : <Eyebrow style={{ color: t.text3, ...style }}>{label}</Eyebrow>;
  const [codeWidth, setCodeWidth] = useState(0);
  const [copied, setCopied] = useState(false);
  const [shareNotice, setShareNotice] = useState<string>();
  const { isAmbassador } = useMe();
  const [code, setCode] = useState<string | null>(null);
  const inviteUrl = code ? referralSignupUrl(code) : undefined;
  const qr = useMemo(() => inviteUrl ? qrSvgPath(inviteUrl) : null, [inviteUrl]);
  const [balance, setBalance] = useState<number | null>(null);
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [approved, setApproved] = useState<boolean | null>(null); // null = not known yet
  const [cashable, setCashable] = useState(0);
  const [paidGoals, setPaidGoals] = useState<Set<number>>(new Set()); // thresholds actually credited
  const [cashingOut, setCashingOut] = useState(false);
  const [bump, setBump] = useState(0);
  const [payouts, setPayouts] = useState<{ connected: boolean; chargesEnabled: boolean } | null>(null);
  const [cashouts, setCashouts] = useState<Cashout[]>([]);
  const [cashoutTotals, setCashoutTotals] = useState({ paidCents: 0, pendingCents: 0 });
  const [settingUp, setSettingUp] = useState(false);
  const payoutReady = !!payouts?.chargesEnabled; // transfers active = we can send them money

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  useEffect(() => {
    let alive = true;
    api.credits.myCode().then((c) => { if (alive) setCode(c); }).catch(() => { if (alive) setCode(''); });
    api.credits.balance().then((b) => { if (alive) setBalance(b); }).catch(() => { if (alive) setBalance(0); });
    api.credits.invites().then((l) => { if (alive) setInvites(l); }).catch(() => { if (alive) setInvites([]); });
    if (isAmbassador) {
      api.credits.milestones().then((m) => { if (alive) setMilestones(m); }).catch(() => {});
      api.credits.ambassadorApproved().then((a) => { if (alive) setApproved(a); }).catch(() => {});
      api.credits.cashable().then((c) => { if (alive) setCashable(c); }).catch(() => {});
      api.credits.cashouts().then((l) => { if (alive) setCashouts(l); }).catch(() => {});
      api.credits.cashoutTotals().then((totals) => { if (alive) setCashoutTotals(totals); }).catch(() => {});
      api.connect.status().then((s) => { if (alive) setPayouts(s); }).catch(() => { if (alive) setPayouts({ connected: false, chargesEnabled: false }); });
      api.credits
        .history()
        .then((h) => {
          if (alive) setPaidGoals(new Set(h.filter((e) => e.kind === 'milestone_bonus').map((e) => e.milestone ?? 0)));
        })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [reloadKey, bump, isAmbassador]);

  const share = async () => {
    if (!inviteUrl) return;
    setShareNotice(undefined);
    if (Platform.OS === 'web' && typeof navigator.share !== 'function') {
      try {
        if (!await Clipboard.setStringAsync(inviteUrl)) throw new Error('Copy failed');
        setShareNotice('Invite link copied. Send it to a friend to invite them.');
      } catch {
        setShareNotice('Could not copy your invite link. Share your invite code or QR code instead.');
      }
      return;
    }
    try {
      const result = await Share.share({
        message: `Join me on noot — book a tutor who already aced your course. Sign up with my invite code ${code}: ${inviteUrl}`,
      });
      if (result.action === Share.sharedAction) {
        void api.analytics.track('invite_shared', result.activityType ? { channel: result.activityType } : {});
      }
    } catch {
      /* user dismissed the sheet */
    }
  };

  const copyCode = async () => {
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => {
        setCopied(false);
        copiedTimer.current = null;
      }, 2000);
    } catch {
      Alert.alert('Could not copy your invite code', 'Please try again.');
    }
  };

  // Counts toward goals the same way the server does: refunded/disputed sessions don't.
  const completed = (invites ?? []).filter((i) => i.completed && !i.reversed).length;
  const nextGoal = milestones.find((m) => m.threshold > completed);

  const setUpPayouts = async () => {
    if (settingUp) return;
    setSettingUp(true);
    try {
      if (await openPayoutSetup()) {
        const s = await api.connect.status().catch(() => null);
        if (s) setPayouts(s);
      }
    } finally {
      setSettingUp(false);
    }
  };

  const cashOut = () => {
    if (cashable < CASHOUT_MIN_CENTS) return;
    if (!payoutReady) {
      Alert.alert('Set up your payout account first', 'Tell us where to send the money, then cash out.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Set up', onPress: () => { void setUpPayouts(); } },
      ]);
      return;
    }
    Alert.alert(
      `Cash out ${dollars(cashable)}?`,
      'That much comes off your credit balance now. The noot team sends it to your payout account by Stripe transfer.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Cash out',
          onPress: async () => {
            setCashingOut(true);
            try {
              await api.credits.requestCashout(cashable);
              Alert.alert('Cash-out requested', 'It shows as pending below until the team sends it to your payout account.');
              setBump((n) => n + 1);
            } catch (e) {
              Alert.alert('Could not cash out', errText(e, 'Please try again.'));
            } finally {
              setCashingOut(false);
            }
          },
        },
      ],
    );
  };

  const renderInviteRow = (invite: Invite, index: number) => {
    const badge = (
      <Badge
        label={invite.reversed ? 'Refunded' : invite.completed ? `+${dollars(invite.rewardCents)}` : 'Joined'}
        tone={invite.completed && !invite.reversed ? 'good' : 'neutral'}
      />
    );
    const content = (
      <>
        <Avatar size={42} label={invite.name.charAt(0) || 'A'} />
        <View style={{ flex: 1, minWidth: 0, gap: large ? 6 : 0 }}>
          <Text style={[styles.name, { color: t.text }]}>{invite.name}</Text>
          <Text style={[styles.sub, { color: t.text3 }]}>
            {invite.reversed
              ? 'Their session was refunded'
              : invite.completed
                ? 'Completed a session'
                : 'Joined — waiting for a qualifying session'}
          </Text>
          {large ? <View style={{ flexDirection: 'row' }}>{badge}</View> : null}
        </View>
        {large ? null : badge}
      </>
    );
    return groupedPresentation ? (
      <View
        key={invite.referralId}
        style={[
          styles.row,
          styles.groupedInviteRow,
          index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border },
        ]}
      >
        {content}
      </View>
    ) : (
      <Card key={invite.referralId} style={styles.row}>{content}</Card>
    );
  };

  return (
    <View>
      {/* balance */}
      <View style={[styles.balance, { backgroundColor: t.accent }]}>
        <Text style={[styles.balanceLabel, groupedPresentation && styles.balanceLabelGrouped, { color: t.onAccent }]}>
          {groupedPresentation ? 'Noot credit' : 'NOOT CREDIT'}
        </Text>
        <Text style={[styles.balanceValue, { color: t.onAccent }]}>{balance == null ? '—' : dollars(balance)}</Text>
        <Text style={[styles.balanceSub, { color: t.onAccent }]}>
          {isAmbassador ? 'Use it on sessions or cash it out' : 'Comes off your next session automatically'}
        </Text>
      </View>

      {/* code + share */}
      <Card style={{ padding: 20, alignItems: 'center', marginTop: 12 }}>
        {sectionLabel('Your invite code')}
        <View style={styles.codeRow}>
          {code === '' ? (
            <Text style={[styles.code, styles.codeValue, { color: t.text3 }]}>—</Text>
          ) : code ? (
            // One line that shrinks to fit (tracker A1). Selectable, so a long-press copies it.
            <Text
              selectable
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.5}
              accessibilityLabel={`Your invite code, ${code.split('').join(' ')}`}
              // At the largest sizes Android's shrink-to-fit can draw nothing, so size it from the measured width.
              allowFontScaling={!large}
              onLayout={large ? (e) => setCodeWidth(e.nativeEvent.layout.width) : undefined}
              style={[
                styles.code,
                styles.codeValue,
                groupedPresentation && styles.codeGrouped,
                { color: t.accentText },
                large && {
                  fontSize: Math.min(
                    30 * Math.min(fontScale, TEXT_CAPS.label),
                    codeWidth ? codeWidth / (code.length * 0.72) : 30,
                  ),
                },
              ]}
            >
              {code}
            </Text>
          ) : (
            <View style={{ flex: 1 }}>
              <Skeleton width={180} height={34} />
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy your invite code"
            accessibilityState={{ disabled: !code }}
            onPress={() => { void copyCode(); }}
            disabled={!code}
            style={[styles.copyBtn, { backgroundColor: t.surface, borderColor: t.border }]}
          >
            <Text style={[styles.copyLabel, { color: code ? t.accentText : t.text3 }]}>{copied ? 'Copied' : 'Copy code'}</Text>
          </Pressable>
        </View>
        {qr ? (
          <View style={styles.inviteQr} accessible accessibilityLabel="QR code for your invite link">
            <Svg width={qr.size * 4} height={qr.size * 4} viewBox={`0 0 ${qr.size} ${qr.size}`}>
              <Path d={qr.path} fill="#111111" />
            </Svg>
          </View>
        ) : null}
        <Pressable
          onPress={share}
          disabled={!code}
          style={[styles.shareBtn, { backgroundColor: code ? t.accent : t.surface2 }]}
        >
          <Ic name="send" size={18} color={code ? t.onAccent : t.text3} strokeWidth={1.9} />
          <Text style={[styles.shareLabel, { color: code ? t.onAccent : t.text3 }]}>Invite a friend</Text>
        </Pressable>
        {shareNotice ? <Text accessibilityLiveRegion="polite" style={{ color: t.text2 }}>{shareNotice}</Text> : null}
      </Card>

      <Card flat style={{ ...styles.how, backgroundColor: t.surfaceAlt }}>
        {sectionLabel('How it works', { marginBottom: 12 })}
        {([
          ['user', 'Your friend uses your link, QR code, or invite code to sign up'],
          ['cap', 'They complete a paid session of at least $20 and 60 minutes'],
          ['gift', 'You get $5 in Noot credit'],
        ] as [IconName, string][]).map(([ic, label]) => (
          <View key={label} style={styles.step}>
            <View
              style={[
                styles.stepIcon,
                groupedPresentation && styles.stepIconGrouped,
                { backgroundColor: groupedPresentation ? 'transparent' : t.accentWeak },
              ]}
            >
              <Ic name={ic} size={groupedPresentation ? 18 : 16} color={t.accent} strokeWidth={1.8} />
            </View>
            <Text style={[styles.stepText, { color: t.text2 }]}>{label}</Text>
          </View>
        ))}
      </Card>

      {/* ambassador goals + cash-out */}
      {isAmbassador ? (
        <>
          {sectionLabel('Ambassador goals', { marginTop: 22, marginBottom: 10 })}
          {approved === false ? (
            <Card flat style={{ padding: 14, marginBottom: 10, backgroundColor: t.surfaceAlt }}>
              <Text style={[styles.goalTitle, { color: t.text }]}>Pending team approval</Text>
              <Text style={[styles.goalSub, { color: t.text3 }]}>
                You earn $5 credit per completed invite now. Goal bonuses and cash-out start once the noot team approves you as an ambassador.
              </Text>
            </Card>
          ) : null}
          <Card style={{ padding: 16 }}>
            {nextGoal ? (
              <>
                <Text maxFontSizeMultiplier={TEXT_CAPS.label} style={[styles.goalTitle, { color: t.text }]}>
                  Next: {nextGoal.threshold} completed invites → {dollars(nextGoal.bonusCents)} bonus
                </Text>
                <View style={[styles.track, { backgroundColor: t.surface2 }]}>
                  <View
                    style={[styles.fill, { backgroundColor: t.accent, width: `${Math.min(100, (completed / nextGoal.threshold) * 100)}%` }]}
                  />
                </View>
                <Text style={[styles.goalSub, { color: t.text3 }]}>{completed} of {nextGoal.threshold} so far</Text>
              </>
            ) : milestones.length ? (
              <Text style={[styles.goalTitle, { color: t.text }]}>You’ve hit every goal — thank you!</Text>
            ) : (
              <Skeleton height={40} />
            )}
            <View style={{ marginTop: 12, gap: 8 }}>
              {milestones.map((m) => {
                // Ticked once that goal's bonus is actually credited.
                const hit = paidGoals.has(m.threshold);
                return (
                  <View key={m.threshold} style={styles.goalRow}>
                    <Ic name={hit ? 'check' : 'target'} size={16} color={hit ? t.good : t.text3} strokeWidth={2} />
                    <Text maxFontSizeMultiplier={TEXT_CAPS.label} style={[styles.goalRowText, { color: hit ? t.text : t.text2 }]}>
                      {m.threshold} completed invites
                    </Text>
                    <Text maxFontSizeMultiplier={TEXT_CAPS.label} style={[styles.goalRowAmt, { color: hit ? t.good : t.text2 }]}>{dollars(m.bonusCents)}</Text>
                  </View>
                );
              })}
            </View>
          </Card>
          {approved ? (
            <Pressable
              onPress={() => { void setUpPayouts(); }}
              disabled={settingUp || payouts === null}
              style={[styles.cashBtn, { borderColor: t.border, backgroundColor: t.surface }]}
            >
              <Ic name={payoutReady ? 'check' : 'card'} size={18} color={payoutReady ? t.good : t.accent} strokeWidth={1.8} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.cashTitle, { color: t.text }]}>Payout account</Text>
                <Text style={[styles.cashSub, { color: t.text3 }]}>
                  {payouts === null
                    ? 'Checking…'
                    : settingUp
                      ? 'Opening Stripe…'
                      : payoutReady
                        ? 'Ready · we send cash-outs here'
                        : payouts.connected
                          ? 'Finish setting up with Stripe'
                          : 'Tell us where to send your money'}
                </Text>
              </View>
              <Ic name="chevR" size={17} color={t.text3} strokeWidth={1.8} />
            </Pressable>
          ) : null}
          <Pressable
            onPress={cashOut}
            disabled={cashingOut || cashable < CASHOUT_MIN_CENTS || (approved === true && payouts === null)}
            style={[styles.cashBtn, { borderColor: t.border, backgroundColor: t.surface }]}
          >
            <Ic name="wallet" size={18} color={t.accent} strokeWidth={1.8} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.cashTitle, { color: t.text }]}>{cashingOut ? 'Requesting…' : 'Cash out credit'}</Text>
              <Text style={[styles.cashSub, { color: t.text3 }]}>
                {approved === null
                  ? ' '
                  : !approved
                    ? 'Opens once the team approves you'
                    : cashable >= CASHOUT_MIN_CENTS
                      ? payoutReady
                        ? `${dollars(cashable)} available now`
                        : `${dollars(cashable)} available · set up your payout account first`
                      : `Available at ${dollars(CASHOUT_MIN_CENTS)}+ · credit earned this week unlocks after 7 days`}
              </Text>
            </View>
          </Pressable>

          {cashouts.length ? (
            <>
              {sectionLabel('Your cash-outs', { marginTop: 22, marginBottom: 10 })}
              <Text style={[styles.cashoutTotals, { color: t.text3 }]}>
                Cashed out {dollars(cashoutTotals.paidCents)}
                {cashoutTotals.pendingCents > 0
                  ? ` · ${dollars(cashoutTotals.pendingCents)} pending`
                  : ''}
              </Text>
              <Card style={{ paddingVertical: 4, paddingHorizontal: 16 }}>
                {cashouts.map((c, i) => {
                  const label = cashoutStatusLabel(c);
                  const date = c.status === 'paid'
                    ? shortDate(c.paidAt ?? c.createdAt)
                    : c.status === 'rejected'
                      ? shortDate(c.rejectedAt ?? c.createdAt)
                      : `Requested ${shortDate(c.createdAt)}`;
                  const color = c.status === 'paid' ? t.good : c.status === 'rejected' ? t.text3 : t.accent;
                  return (
                    <Pressable
                      key={c.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${dollars(c.amountCents)} cash-out. ${label}. Requested ${shortDate(c.createdAt)}`}
                      onPress={() => {
                        const details = [`Requested ${shortDate(c.createdAt)}`, label];
                        if (c.status === 'paid') {
                          details.push(`Sent ${shortDate(c.paidAt ?? c.createdAt)}`);
                          details.push('Stripe moves it from your payout account to your bank on your payout schedule.');
                          if (c.transferRef) details.push(`Reference …${c.transferRef}`);
                        } else if (c.status === 'rejected') {
                          details.push(`Returned ${shortDate(c.rejectedAt ?? c.createdAt)}`);
                          details.push('The amount went back to your Noot credit.');
                        }
                        Alert.alert(`${dollars(c.amountCents)} cash-out`, details.join('\n'));
                      }}
                      style={[styles.cashoutRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border }]}
                    >
                      <View style={[styles.dot, { backgroundColor: color }]} />
                      <View style={styles.cashoutText}>
                        <Text style={[styles.cashoutLabel, { color: t.text2 }]}>{label}</Text>
                        <Text style={[styles.cashoutDate, { color: t.text3 }]}>{date}</Text>
                      </View>
                      <Text style={[styles.cashoutAmt, { color: t.text }]}>{dollars(c.amountCents)}</Text>
                    </Pressable>
                  );
                })}
              </Card>
            </>
          ) : null}
        </>
      ) : null}

      {/* people you invited */}
      {sectionLabel('People you invited', { marginTop: 22, marginBottom: 10 })}
      {invites == null ? (
        <View style={{ gap: 10 }}>
          <Skeleton height={64} radius={16} />
          <Skeleton height={64} radius={16} />
        </View>
      ) : invites.length === 0 ? (
        <EmptyState
          icon="gift"
          title="No invites yet"
          subtitle="Share your code — friends who sign up with it show up here."
          actionLabel={code ? 'Invite a friend' : undefined}
          onAction={code ? share : undefined}
        />
      ) : (
        groupedPresentation ? (
          <View style={[styles.invitesGroup, { backgroundColor: t.surface }]}>
            {invites.map(renderInviteRow)}
          </View>
        ) : (
          <View style={{ gap: 10 }}>{invites.map(renderInviteRow)}</View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inviteQr: { alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: 16, overflow: 'hidden' },
  balance: { borderRadius: 20, padding: 18 },
  balanceLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1, opacity: 0.9 },
  balanceLabelGrouped: { fontSize: 14, fontWeight: '600', letterSpacing: 0 },
  balanceValue: { fontSize: 40, fontWeight: '800', marginTop: 4 },
  balanceSub: { fontSize: 12.5, opacity: 0.9, marginTop: 2 },
  code: { fontSize: 30, fontWeight: '700', letterSpacing: 1, marginTop: 8, alignSelf: 'stretch', textAlign: 'center' },
  codeRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: 8, marginTop: 8 },
  codeValue: { flex: 1, minWidth: 0, marginTop: 0, alignSelf: 'auto' },
  codeGrouped: { letterSpacing: 0 },
  copyBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderWidth: 1 },
  copyLabel: { fontSize: 13, fontWeight: '700' },
  shareBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16, minHeight: 48, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 14, alignSelf: 'stretch' },
  shareLabel: { fontSize: 15, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
  how: { marginTop: 12, padding: 16 },
  sectionTitle: { fontSize: 15, fontWeight: '600' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  stepIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  stepIconGrouped: { width: 24, height: 24, borderRadius: 0 },
  stepText: { flex: 1, fontSize: 14 },
  goalTitle: { fontSize: 14.5, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, marginTop: 10, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  goalSub: { fontSize: 12, marginTop: 6 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  goalRowText: { flex: 1, fontSize: 13.5 },
  goalRowAmt: { fontSize: 13.5, fontWeight: '700' },
  cashBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, marginTop: 10 },
  cashTitle: { fontSize: 14.5, fontWeight: '700' },
  cashSub: { fontSize: 12, marginTop: 1 },
  cashoutRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cashoutText: { flex: 1 },
  cashoutLabel: { fontSize: 13 },
  cashoutDate: { fontSize: 12, marginTop: 1 },
  cashoutTotals: { fontSize: 12.5, marginBottom: 8 },
  cashoutAmt: { fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  invitesGroup: { borderRadius: 20, overflow: 'hidden', paddingHorizontal: 4 },
  groupedInviteRow: { paddingVertical: 14, paddingHorizontal: 12 },
  name: { fontSize: 15, fontWeight: '600' },
  sub: { fontSize: 12.5, marginTop: 1 },
});
