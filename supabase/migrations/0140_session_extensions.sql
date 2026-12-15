create table public.session_extensions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  minutes int not null check (minutes in (15, 30)),
  original_end timestamptz not null,
  amount_cents int not null check (amount_cents between 50 and 99999999),
  payout_cents int not null check (payout_cents between 0 and amount_cents),
  status text not null default 'authorizing'
    check (status in ('authorizing', 'pending', 'approved', 'denied', 'expired')),
  stripe_payment_intent_id text unique,
  stripe_transfer_id text,
  refunded_cents int not null default 0 check (refunded_cents between 0 and amount_cents),
  hold_released_at timestamptz,
  settled_at timestamptz,
  last_attempt_at timestamptz,
  created_at timestamptz not null default now()
);
create index session_extensions_booking_idx on public.session_extensions (booking_id);
create unique index session_extensions_one_open on public.session_extensions (booking_id)
  where status in ('authorizing', 'pending');

alter table public.session_extensions enable row level security;
revoke all on public.session_extensions from public, anon, authenticated;
grant select, insert, update, delete on public.session_extensions to service_role;
create policy session_extensions_service_only on public.session_extensions
  for all to service_role using (true) with check (true);
grant select (booking_id, minutes) on public.session_extensions to authenticated;
grant select (amount_cents, payout_cents, refunded_cents, settled_at, hold_released_at)
  on public.session_extensions to authenticated;
create policy session_extensions_participant_read on public.session_extensions
  for select to authenticated using (
    status = 'approved' and exists (
      select 1 from public.bookings b where b.id = booking_id
        and (select auth.uid()) in (b.student_id, b.tutor_id)
    )
  );

create function public.session_extension_action(
  p_actor uuid, p_booking uuid, p_action text, p_minutes int default null, p_extension uuid default null
) returns jsonb
language plpgsql set search_path = public, pg_temp
as $$
declare
  b public.bookings%rowtype;
  e public.session_extensions%rowtype;
  v_now timestamptz;
  v_start timestamp;
  v_end timestamp;
  v_original_minutes int;
  v_coverage tsmultirange;
  v_open jsonb;
  v_options jsonb := '[]'::jsonb;
  v_available boolean;
  v_amount int;
  v_payout int;
  m int;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found or p_actor is null or p_actor not in (b.student_id, b.tutor_id) then
    raise exception 'Session not found' using errcode = 'P0002';
  end if;
  if p_action is null or p_action not in ('options', 'start', 'submit', 'approve', 'deny', 'abandon')
    or (p_action in ('start', 'submit', 'abandon') and p_actor <> b.student_id)
    or (p_action in ('approve', 'deny') and p_actor <> b.tutor_id) then
    raise exception 'Action not permitted' using errcode = '42501';
  end if;
  v_now := clock_timestamp();

  if p_extension is not null then
    select * into e from public.session_extensions where booking_id = b.id and id = p_extension for update;
  else
    select * into e from public.session_extensions
      where booking_id = b.id and status in ('authorizing', 'pending') for update;
  end if;

  if p_action in ('deny', 'abandon') then
    if e.id is null or (e.status <> case when p_action = 'deny' then 'pending' else 'authorizing' end
                       and e.status <> 'denied') then
      raise exception 'This request is no longer open' using errcode = 'P0001';
    end if;
    if e.status <> 'denied' then
      update public.session_extensions set status = 'denied' where id = e.id returning * into e;
      if p_action = 'deny' then
        perform public.create_notification(b.student_id, 'booking', 'Extra time declined',
          'Your tutor declined the extension. The extra payment hold will be released.',
          jsonb_build_object('bookingId', b.id));
      end if;
    end if;
    return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes);
  end if;

  if (p_action = 'submit' and e.status = 'pending') or (p_action = 'approve' and e.status = 'approved') then
    return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes);
  end if;

  v_available := b.status = 'confirmed' and v_now >= b.scheduled_at and v_now < b.scheduled_end
    and b.dispute_status = 'none' and b.settlement_intent is null
    and b.completion_claimed_at is null and b.no_show_claimed_at is null
    and b.reschedule_proposed_at is null
    and b.price > 0 and coalesce(left(b.stripe_payment_intent_id, 3) = 'pi_', false);

  if v_available and (e.id is null or e.original_end = b.scheduled_end) then
    select b.duration_minutes - coalesce(sum(minutes), 0)::int into v_original_minutes
      from public.session_extensions where booking_id = b.id and status = 'approved';
    v_start := b.scheduled_end at time zone 'America/Chicago';
    -- A disappearing availability row must not race approval. The existing bookings
    -- exclusion constraint is the final guard against concurrent bookings.
    select range_agg(tsrange(v_start::date + windows.start_time, v_start::date + windows.end_time, '[)'))
      into v_coverage
      from (
        select start_time, end_time from public.tutor_availability
        where tutor_id = b.tutor_id and day_of_week = extract(dow from v_start)
        for share
      ) windows;
    foreach m in array array[15, 30] loop
      v_end := (b.scheduled_end + make_interval(mins => m)) at time zone 'America/Chicago';
      if b.duration_minutes + m <= 480 and v_original_minutes > 0
        -- Existing Daily participant tokens only cover 30 minutes past the original end.
        and (b.session_type <> 'video' or b.duration_minutes - v_original_minutes + m <= 30)
        and v_end = v_start + make_interval(mins => m)
        and v_coverage @> tsrange(v_start, v_end, '[)')
        and not exists (
          select 1 from public.bookings other
          where other.id <> b.id and other.tutor_id = b.tutor_id
            and other.status in ('pending', 'confirmed')
            and other.scheduled_at < b.scheduled_end + make_interval(mins => m)
            and other.scheduled_end > b.scheduled_end
        )
        and not exists (
          select 1 from public.tutor_interviews interview
          where interview.tutor_id = b.tutor_id and interview.cancelled_at is null
            and interview.scheduled_at < b.scheduled_end + make_interval(mins => m)
            and interview.scheduled_at > b.scheduled_end - interval '60 minutes'
        ) then
        v_amount := round((b.price + b.student_fee) * 100 * m / v_original_minutes);
        v_payout := round(b.tutor_payout_amount * 100 * m / v_original_minutes);
        if v_amount between 50 and 99999999 then
          v_options := v_options || jsonb_build_array(jsonb_build_object('minutes', m, 'amountCents', v_amount));
        end if;
      end if;
    end loop;
  end if;

  if p_action = 'options' then
    if e.status = 'pending' or (e.status = 'authorizing' and p_actor = b.student_id) then
      v_open := jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes,
                                 'amountCents', e.amount_cents);
    end if;
    return jsonb_build_object('options', case when p_actor = b.student_id and e.id is null then v_options
                                             else '[]'::jsonb end, 'request', v_open,
                              'durationMinutes', b.duration_minutes);
  end if;

  if p_action = 'start' and e.status = 'authorizing' and p_minutes = e.minutes then
    if not v_options @> jsonb_build_array(jsonb_build_object('minutes', p_minutes)) then
      raise exception 'That extra time is no longer available' using errcode = 'P0001';
    end if;
    return jsonb_build_object('id', e.id);
  end if;
  if p_action = 'start' then
    if e.id is not null or p_minutes is null
      or not v_options @> jsonb_build_array(jsonb_build_object('minutes', p_minutes)) then
      raise exception 'That extra time is no longer available' using errcode = 'P0001';
    end if;
    insert into public.session_extensions (booking_id, minutes, original_end, amount_cents, payout_cents)
      values (b.id, p_minutes, b.scheduled_end,
              round((b.price + b.student_fee) * 100 * p_minutes / v_original_minutes),
              round(b.tutor_payout_amount * 100 * p_minutes / v_original_minutes))
      returning * into e;
    return jsonb_build_object('id', e.id);
  end if;

  if e.id is null or e.stripe_payment_intent_id is null or e.original_end <> b.scheduled_end
    or not v_options @> jsonb_build_array(jsonb_build_object('minutes', e.minutes)) then
    raise exception 'That extra time is no longer available' using errcode = 'P0001';
  end if;

  if p_action = 'submit' and e.status = 'authorizing' then
    update public.session_extensions set status = 'pending' where id = e.id returning * into e;
    perform public.create_notification(b.tutor_id, 'booking', 'Extra time requested',
      format('Your student requested %s more minutes. Open Sessions to respond.', e.minutes),
      jsonb_build_object('bookingId', b.id, 'event', 'session_extension_requested'));
  elsif p_action = 'approve' and e.status = 'pending' then
    update public.bookings set duration_minutes = duration_minutes + e.minutes where id = b.id;
    update public.session_extensions set status = 'approved' where id = e.id returning * into e;
    perform public.create_notification(b.student_id, 'booking', 'Extra time approved',
      format('Your tutor added %s minutes to your session.', e.minutes),
      jsonb_build_object('bookingId', b.id));
  else
    raise exception 'This request is no longer open' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes);
end
$$;
revoke all on function public.session_extension_action(uuid, uuid, text, int, uuid) from public, anon, authenticated;
grant execute on function public.session_extension_action(uuid, uuid, text, int, uuid) to service_role;

-- Claim expiry under the same booking and extension locks as tutor approval.
create function public.expire_session_extension(p_extension uuid) returns boolean
language plpgsql set search_path = public, pg_temp
as $$
declare
  b public.bookings%rowtype;
  e public.session_extensions%rowtype;
begin
  select bookings.* into b from public.bookings
    join public.session_extensions x on x.booking_id = bookings.id
    where x.id = p_extension for update of bookings;
  select * into e from public.session_extensions where id = p_extension for update;
  if e.status is null or e.status = 'approved' then return false; end if;
  if e.status in ('denied', 'expired') then return true; end if;
  if e.original_end > clock_timestamp() and b.status = 'confirmed' and e.original_end = b.scheduled_end then
    return false;
  end if;
  update public.session_extensions set status = 'expired' where id = e.id;
  return true;
end
$$;
revoke all on function public.expire_session_extension(uuid) from public, anon, authenticated;
grant execute on function public.expire_session_extension(uuid) to service_role;

create function public.due_session_extensions() returns setof public.session_extensions
language sql set search_path = public, pg_temp
as $$
  select e.* from public.session_extensions e join public.bookings b on b.id = e.booking_id
  where e.stripe_payment_intent_id is not null
    and (
      (e.status = 'approved' and e.settled_at is null and b.status in ('completed', 'cancelled', 'no_show'))
      or (e.status <> 'approved' and e.hold_released_at is null and
          (e.status in ('denied', 'expired') or e.original_end <= now()
           or b.status <> 'confirmed' or b.scheduled_end <> e.original_end))
    )
  order by coalesce(e.last_attempt_at, e.created_at), e.id
  limit 25
$$;
revoke all on function public.due_session_extensions() from public, anon, authenticated;
grant execute on function public.due_session_extensions() to service_role;
