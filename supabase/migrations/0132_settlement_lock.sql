alter table public.bookings
  add column settlement_locked_at timestamptz,
  add column settlement_lock_id uuid;
