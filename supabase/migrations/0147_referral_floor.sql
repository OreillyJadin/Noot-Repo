create or replace function public.award_invite_rewards(p_booking uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  b record;
  r record;
  awarded int := 0;
  n int;
begin
  -- FOR UPDATE: a concurrent reverse_invite_rewards (which updates this row) can't slip in
  -- between this check and the reward insert.
  select id, student_id, tutor_id, status, credit_reversed_at, price, duration_minutes
    into b from bookings where id = p_booking for update;
  -- Refunded in full or disputed (e.g. before a complete-session retry got here): no reward.
  if b.id is null or b.status <> 'completed' or b.credit_reversed_at is not null
     or b.price < 20 or b.duration_minutes < 60 then
    return 0;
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
