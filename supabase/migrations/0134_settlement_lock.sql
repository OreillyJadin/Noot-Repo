-- Exclusive settlement lease, durable settlement intent, and cancellation terms on bookings (AMB-02).
-- Prevents concurrent final settlement paths (auto-complete, no-show settlement,
-- cancellation, clear-evidence contest, admin dispute resolution) from both
-- entering Stripe before either writes a terminal status, and prevents a stale-lock
-- takeover or retry from switching outcomes or recomputing cancellation terms.
-- Constraints are added NOT VALID under a short lock_timeout so the metadata-only
-- ALTER TABLE never scans bookings under AccessExclusiveLock; NOT VALID checks are
-- enforced immediately on all new INSERT/UPDATE rows (all existing rows are NULL).
-- VALIDATE CONSTRAINT can be run separately in its own transaction if desired.
set local lock_timeout = '5s';

alter table public.bookings
  add column settlement_locked_at timestamptz,
  add column settlement_lock_id uuid,
  add column settlement_intent text,
  add column settlement_cancel_actor text,
  add column settlement_cancel_refund_percent integer;

alter table public.bookings
  add constraint bookings_settlement_intent_check
    check (settlement_intent in ('completed', 'student_no_show', 'tutor_no_show', 'cancelled')) not valid,
  add constraint bookings_settlement_cancel_actor_check
    check (settlement_cancel_actor in ('student', 'tutor')) not valid,
  add constraint bookings_settlement_cancel_refund_percent_check
    check (settlement_cancel_refund_percent between 0 and 100) not valid;
