// What to do once a session exists, regardless of HOW it was established
// (magic-link callback, email+password, or biometric unlock). Keeping this in one
// place means every auth path lands users in the same spot: accounts with a password go to
// their role's home, brand-new ones start the onboarding flow, and one that has a password
// but never accepted the Terms or the current Community Guidelines accepts them first. The
// decision itself is lib/postAuthRoute.ts.
import type { ImperativeRouter } from 'expo-router';
import { api } from '@noot/core';
import { claimPendingInvite } from './pendingInvite';
import { accountStateFrom, decidePostAuthRoute, lookupWithRetry } from './postAuthRoute';
import type { Role } from './store';
import { markAppReady } from './pushOpen';
import { takeSharedTutor } from './tutorShareRoute';

export interface RouteAfterAuthResult {
  /** False if the account couldn't be read — nothing was navigated; let the user retry. */
  ok: boolean;
  /** The role we routed as (student unless the user's active role is tutor/ambassador). */
  role: Role;
  /** True if we sent them into onboarding (no password yet) rather than a home. */
  onboarding: boolean;
}

/** Shown by callers when routeAfterAuth returns ok: false. */
export const ACCOUNT_UNAVAILABLE = "Couldn't load your account. Check your connection and try again.";

/**
 * The account that signed in by typing its password this launch. Remembered because the
 * accept-Terms screen comes back through routeAfterAuth without that proof in hand, and an
 * account created with its password (dashboard, script) has nothing stamped to show for it —
 * it would be sent to "Create your password". Keyed by account, so it never carries over to
 * whoever signs in next.
 */
let provenPasswordFor: string | null = null;

/**
 * Read the signed-in account and navigate. One that has created its password lands on its
 * role's home; a new one starts onboarding at /verified. If the account can't be read (after
 * retries) it navigates NOWHERE and returns ok: false — a failed request must never put an
 * existing user back into onboarding (ERR-001). Uses router.replace so auth screens don't
 * linger in the back stack.
 */
export async function routeAfterAuth(
  router: ImperativeRouter,
  setRole: (r: Role) => void,
  /** They just signed in by typing their password — proof they have one, whatever is stamped
   *  (an account made in the dashboard or by a script is created with its password). */
  provenPassword = false,
): Promise<RouteAfterAuthResult> {
  // A friend's code from the sign-up screen, if this is the account it was typed for. Not
  // awaited: it must never hold up or fail a sign-in.
  void claimPendingInvite();
  const read = await lookupWithRetry(async () => {
    const me = await api.getMe();
    if (me && provenPassword) provenPasswordFor = me.id;
    return me ? accountStateFrom(me, provenPassword || provenPasswordFor === me.id) : null;
  });
  const route = decidePostAuthRoute(read.ok ? { ok: true, account: read.value } : { ok: false });
  if (route.kind === 'unavailable') return { ok: false, role: 'student', onboarding: false };
  if (route.kind === 'age') {
    router.replace('/age_gate');
    return { ok: true, role: 'student', onboarding: false };
  }
  if (route.kind === 'under_age') {
    router.replace('/under_age');
    return { ok: true, role: 'student', onboarding: false };
  }
  if (route.kind === 'terms') {
    // Not onboarding (they have a password) and not home: one screen, then back through here.
    router.replace('/accept_terms');
    return { ok: true, role: 'student', onboarding: false };
  }
  if (route.kind === 'guidelines') {
    router.replace('/guidelines');
    return { ok: true, role: 'student', onboarding: false };
  }
  if (route.kind === 'home') {
    setRole(route.role);
    const tutorId = takeSharedTutor();
    if (tutorId) router.replace({ pathname: '/tutor/[id]', params: { id: tutorId } });
    else router.replace(route.route);
    markAppReady();
    return { ok: true, role: route.role, onboarding: false };
  }
  router.replace('/verified');
  return { ok: true, role: 'student', onboarding: true };
}
