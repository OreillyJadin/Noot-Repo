-- Exclusive settlement lease and durable settlement intent on bookings (AMB-02).
-- Prevents concurrent final settlement paths (auto-complete, no-show settlement,
-- cancellation, clear-evidence contest, admin dispute resolution) from both
-- entering Stripe before either writes a terminal status, and prevents a stale-lock
-- takeover from switching to a different outcome after Stripe work has begun.
alter table public.bookings
  add column settlement_locked_at timestamptz,
  add column settlement_lock_id uuid,
  add column settlement_intent text
    check (settlement_intent in ('completed', 'student_no_show', 'tutor_no_show', 'cancelled'));
