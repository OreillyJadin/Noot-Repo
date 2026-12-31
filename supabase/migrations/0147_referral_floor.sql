create or replace function public.award_invite_rewards(p_booking uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  b record;
  r record;
  awarded int := 0;
  n int;
  original_minutes int;
  extension_price_cents numeric;
begin
  -- FOR UPDATE: a concurrent reverse_invite_rewards (which updates this row) can't slip in
  -- between this check and the reward insert.
  select id, student_id, tutor_id, status, credit_reversed_at, price, duration_minutes
    into b from bookings where id = p_booking for update;
  -- Refunded in full or disputed (e.g. before a complete-session retry got here): no reward.
  if b.id is null or b.status <> 'completed' or b.credit_reversed_at is not null
     or b.duration_minutes < 60 then
    return 0;
  end if;
  if b.price < 20 then
    select b.duration_minutes - coalesce(sum(minutes), 0)::int into original_minutes
      from session_extensions where booking_id = b.id and status = 'approved';
    if original_minutes <= 0 then
      return 0;
    end if;
    -- Extensions charge the original per-minute rate plus the student fee.
    -- Count only the settled, unrefunded share of their session price.
    select coalesce(sum(round(round(b.price * 100 * minutes / original_minutes)
          * (amount_cents - refunded_cents) / amount_cents)), 0)
      into extension_price_cents
      from session_extensions
      where booking_id = b.id and status = 'approved' and settled_at is not null
        and stripe_payment_intent_id is not null and hold_released_at is null
        and amount_cents > refunded_cents;
    if b.price * 100 + extension_price_cents < 2000 then
      return 0;
    end if;
  end if;
  for r in
    select id, ambassador_id from referrals
     where referred_user_id in (b.student_id, b.tutor_id)
       -- a session with the person who invited you earns them nothing (no self-dealing)
       and ambassador_id not in (b.student_id, b.tutor_id)
       -- referrals already handled under the old cash bonus (paid or converted above)
       and not exists (select 1 from referral_bonuses rb where rb.referral_id = referrals.id)
  loop
    insert into credit_ledger (user_id, amount_cents, kind, referral_id, booking_id)
    values (r.ambassador_id, 500, 'invite_reward', r.id, b.id)
    on conflict (referral_id) where kind = 'invite_reward' do nothing;
    get diagnostics n = row_count;
    awarded := awarded + n;
    if n > 0 then
      perform award_milestones(r.ambassador_id);
    end if;
  end loop;
  return awarded;
end $$;
revoke execute on function public.award_invite_rewards(uuid) from public, anon, authenticated;
grant execute on function public.award_invite_rewards(uuid) to service_role;

create function public.award_invite_rewards_after_extension_settlement()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform award_invite_rewards(new.booking_id);
  return new;
end $$;
revoke execute on function public.award_invite_rewards_after_extension_settlement()
  from public, anon, authenticated;

create trigger award_invite_rewards_after_extension_settlement
  after update of settled_at on public.session_extensions
  for each row when (
    old.settled_at is null and new.settled_at is not null and new.status = 'approved'
    and new.stripe_payment_intent_id is not null and new.hold_released_at is null
    and new.amount_cents > new.refunded_cents
  )
  execute function public.award_invite_rewards_after_extension_settlement();
