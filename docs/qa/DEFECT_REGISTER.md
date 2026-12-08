# QA defect register

The original findings came from the QA workstreams. iOS screenshot references are basenames only; screenshots are not committed.

Related QA docs: [APP_INVENTORY.md](APP_INVENTORY.md) · [TEST_PLAN.md](TEST_PLAN.md) · [SECURITY_REVIEW.md](SECURITY_REVIEW.md) · [TEST_RESULTS.md](TEST_RESULTS.md).

## Verification — 2026-12-08

Target: `main` at `c852009` (iOS 1.0.1 build 28 source). Checks ran on Linux, a Pixel 6 Android API 34 emulator using Expo Go, and local Supabase with demo fixtures and simulated payments. No production data was queried or modified. This was not a fresh iPhone or App Store build retest.

GitHub closed the individual audit PRs #78–#92 without merging them directly; their fixes landed together via [#94](https://github.com/OreillyJadin/Noot-Repo/pull/94) (`7fa4acd`). Counts below are this run's results, not the original workstream counts.

## Still open or needs verification

| ID | Severity | Area | Summary | Status | PR | Migration | Evidence/regression test |
|---|---|---|---|---|---|---|---|
| AMB-04 | Low | Rate limit | Signed-out invite-code limit is keyed on an IP header. | Open — reproduced locally; production edge unverified | — | — | `scripts/verify_definer_lockdown.mts` 13/13: 30 requests passed for one local bucket, the 31st was rate-limited, and the local gateway accepted caller-supplied headers as separate buckets. This does not establish what production forwards. |
| TUT-5 | Low | Availability | Direct writes still accept overlapping availability on the same day. | Open for direct writes; app save verified fixed | #94 (merge on app save) | — | As the authenticated demo tutor, direct SQL stored both 14:00–16:00 and 15:00–17:00; rolled back. The same input through `api.profile.updateAvailability` against the local stack stored one 14:00–17:00 window. `packages/core/test/availability.test.ts` 7/7. The product decision to merge was already made. |
| AMB-02 | High | Session lifecycle | Completion versus cancel/no-show could produce conflicting terminal outcomes. | Needs updated race coverage; original terminal race unverified | #79 via #94; workflow changed in #209 | 0128 | `scripts/verify_session_race.mts` 3/8: both requests returned 200 in 5/8 completion/cancel and 6/6 completion/no-show races. The legacy script treats 200 as a terminal result, but #209 returns pending claims without final settlement. `scripts/verify_noshow_claims.mts` 18/18 with local simulated/no-payment fixtures; this tests the current claim lifecycle, not concurrent settlement. |
| IOS-2 | Medium | A11y | Dynamic Type AX-XXXL: titles/tab labels break mid-word; chips clip. | Merged; fresh large-text retest unverified | #109 | — | Historical Android large-text pass in the PR; see [DYNAMIC_TYPE.md](DYNAMIC_TYPE.md). The fresh Android Expo Go run at 2.6×/540 dpi did not reach the app screens (LogBox/splash); iPhone AX-XXXL still requires a separate retest. No dedicated automated visual regression test found. |

## Verified fixed on main

| ID | Severity | Area | Summary | Status | PR | Migration | Evidence/regression test |
|---|---|---|---|---|---|---|---|
| SEC-006 | Medium | Data exposure | Any authenticated user could read sensitive tutor fields. | Verified fixed | #100 | 0086 | `scripts/verify_tutor_public_fields.mts` 98/98: private rows are owner/admin only; other users use the public view. |
| AMB-01 | High | Ambassador credit | Concurrent invite rewards could skip the 5-invite milestone bonus. | Verified fixed | #78 via #94 | 0075 | `scripts/verify_credits.mts` 87/87, including concurrent rewards issuing the 5-invite bonus exactly once. |
| AMB-02b | Medium | Cancellation | Completed/no-show sessions could still be cancelled and refunded. | Verified fixed for terminal bookings | #79/#87 via #94 | — | `scripts/verify_booking_state.mts` 11/11, including HTTP 409 for completed and no-show bookings and no completed-booking refund or credit movement. The legacy race script instead tried cancelling a pending claim; see AMB-02. |
| AMB-03 | Medium | RLS | Users could write their own ambassador totals, earnings and code. | Verified fixed | #80 via #94 | 0076 | `scripts/verify_credits.mts` 87/87, including refusal of those writes. |
| TUT-1 | High | Ratings | Pending/confirmed/cancelled bookings could be rated. | Verified fixed | #82/#87 via #94 | — | `scripts/verify_rating_completed_only.mts` 10/14: pending, confirmed and cancelled requests returned 409 and inserted no reviews. Four assertions assumed immediate completion, but the fixture now opens a 24-hour claim. `scripts/verify_booking_state.mts` 11/11 and `scripts/verify_rating_guards.mts` 12/12 verify ratings on actual completed fixtures. |
| TUT-2 | High | Pricing | Direct writes bypassed the database rate bounds. | Verified fixed | #83 via #94 | 0085 | `scripts/verify_tutor_rate_bounds.mts` 24/24; direct writes now enforce $20–$120. |
| TUT-3 | Low | UI | Community Guidelines repeated paragraphs in sections without bullets. | Unit-verified; device retest not done | #84 via #94 | — | `apps/mobile/test/guidelines.test.ts` 3/3, including every paragraph appearing exactly once in the split. |
| TUT-4 | Medium | Pricing | The server accepted $0–$9.99 below the then-$10 app floor. | Verified fixed | #108, #169, #191 | 0087, 0103, 0120 | Authenticated local SQL: `set_tutor_courses` rejected $5 and left the stored $28 rate unchanged. `scripts/verify_tutor_rate_bounds.mts` 24/24: the app and database floor are $20; legacy $10 input for a new course is stored at $20. The original count of four production rows below $10 is historical and was not rechecked. |
| SEC-001 | High | Booking | Bookings and student reschedules could fall outside availability. | Verified fixed | #85 via #94 | — | `scripts/verify_tutor_availability.mts` 18/18: Chicago 09:00 outside availability and 18:30 + 60 min past closing returned 409 for booking/reschedule. |
| SEC-002 | High | Account deletion | A deleted account's old access token still read/wrote via PostgREST. | Verified fixed | #86 via #94 | 0070 | After `scripts/e2e_users.mts`, `scripts/verify_deleted_token.mts` 11/11: deletion succeeded; old-token reads were empty, writes failed RLS and the booking endpoint returned 401. |
| SEC-003 | High | Cancellation | Completed booking could be cancelled with a full refund. | Verified fixed | #87/#79 via #94 | — | `scripts/verify_booking_state.mts` 11/11; 409 and no refund/credit movement (see AMB-02b). |
| SEC-004 | Medium | Ratings | Pending/cancelled bookings could be rated. | Verified fixed | #87/#82 via #94 | — | `scripts/verify_booking_state.mts` 11/11; pending/cancelled/no-show ratings returned 409 and no reviews were inserted. |
| SEC-005 | High | Users/ban | Users could rewrite their own email, evading the banned re-registration block. | Verified fixed | #88 via #94 | 0071 | `scripts/verify_user_email_lock.mts` 7/7, including the rejected own-row email change. |
| IOS-1 | Medium | UI | Cancel/no-show strip showed another booking's day/time. | Android cancellation and unit-verified; no fresh iPhone retest | #89 via #94 | — | Android displayed the same seeded date/time in Sessions and the cancellation recap. `apps/mobile/test/formatSessionTime.test.ts` 9/9 checks both recaps. Historical iOS evidence: `ios_04_cancel_screen_suspect.png`, `ios_07_cancel_fixed.png`, `ios_08_noshow_fixed.png`. No fresh visual no-show recap retest. |
| STU-01 | Medium | Profile | Invalid first/last names were accepted on the client and server. | Verified fixed by unit/API tests | #90 via #94 | 0080 | `apps/mobile/test/profileValidation.test.ts` 4/4; `scripts/verify_profile_names.mts` 5/5. |
| STU-02 | Low | Guidelines | Paragraphs rendered twice (same as TUT-3). | Unit-verified; device retest not done | #84 via #94 | — | `apps/mobile/test/guidelines.test.ts` 3/3. |
| STU-03 | Medium | Ratings | A pending/future booking could be rated. | Verified fixed | #82/#91 via #94 | — | `scripts/verify_rating_guards.mts` 12/12, including a 409 for a future pending booking. See TUT-1 for the older script's stale completion assertions. |
| STU-04 | Low | Ratings | The API persisted comments longer than the UI's 500-character cap. | Verified fixed | #91 via #94 | — | `scripts/verify_rating_guards.mts` 12/12: 500 was saved, 501 was rejected without altering the review. |
| STU-05 | Medium | History | `api.listPast` omitted no-show bookings. | Verified fixed | #92 via #94 | — | `scripts/verify_past_scope.mts` 9/9, including past no-shows. |
| STU-06 | Medium | History | Dual-role users saw tutor bookings in student history. | Verified fixed | #92 via #94 | — | `scripts/verify_past_scope.mts` 9/9, including role-scoped history. |
| STU-07 | Medium | Auth/navigation | Android Back after sign-out/deletion could restore the previous user's cached Sessions screen. | Sign-out verified fixed on Android; deletion checked at API/auth level | #103 | — | With a real local booking visible in Sessions, Profile → Sign out returned to the landing page; Android Back exited to the launcher without showing Sessions. The root guard also listens for session loss. `apps/mobile/test/signedOutRoutes.test.ts` 4/4; `scripts/verify_sign_out.mts` 4/4; `scripts/verify_forced_sign_out.mts` 6/6. Account-deletion navigation was not exercised on Android. |

## Superseded on main

| ID | Severity | Area | Summary | Status | PR | Migration | Evidence/regression test |
|---|---|---|---|---|---|---|---|
| IOS-3 | Medium | UI/money | No-show report displayed a $40 refund for a $46.80 payment. | Original fix merged; report no longer quotes an immediate refund | #89 via #94; report changed in #209 | 0128 | `apps/mobile/test/noShowAmount.test.ts` 5/5, including $46.80 with the paid fee. Current report copy waits for claim resolution; `scripts/verify_no_show_policy_ui.mts` 17/17 and `scripts/verify_noshow_claims.mts` 18/18. No fresh iPhone retest or live Stripe settlement. Historical: `ios_09_noshow_refund_fixed.png`. |

## Duplicates/overlaps

- SEC-003 ≈ AMB-02b.
- SEC-004 ≈ TUT-1 ≈ STU-03.
- TUT-3 ≈ STU-02.
- `submit-rating` was touched by #82, #87, and #91.
- `cancel-booking` was touched by #79 and #87.

## Product decisions pending

- AMB-04: signed-out invite-code rate-limit key when IP headers are caller-settable.
- TUT-5: whether to enforce the app's existing merge behavior on direct database writes as well.
- No-show ratability after #82.

## Observations (not defects)

- Dark mode is an in-app preference, defaults to light, and ignores system appearance.
- Slot picker uses device-local time while server availability checks use America/Chicago.
- Picker offers 90/120-minute starts that overrun the availability window.
- Android reschedule-via-UI attempt did not complete once; request was not captured, so this remains unconfirmed. API reschedule passed.
