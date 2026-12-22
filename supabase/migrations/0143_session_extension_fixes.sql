alter table public.session_extensions
  drop constraint if exists session_extensions_minutes_check,
  add constraint session_extensions_minutes_check check (minutes in (15, 30, 60)),
  drop constraint if exists session_extensions_amount_cents_check,
  add constraint session_extensions_amount_cents_check check (amount_cents = 0 or amount_cents between 50 and 99999999);

create or replace function public.session_extension_action(
  p_actor uuid, p_booking uuid, p_action text, p_minutes int default null, p_extension uuid default null
) returns jsonb
language plpgsql set search_path = public, pg_temp
as $$
declare
  b public.bookings%rowtype;
  e public.session_extensions%rowtype;
  v_now timestamptz;
  v_original_minutes int;
  v_duration_minutes int;
  v_is_free boolean;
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
          case when e.amount_cents > 0
            then 'Your tutor declined the extension. The extra payment hold will be released.'
            else 'Your tutor declined the extension request.'
          end,
          jsonb_build_object('bookingId', b.id));
      end if;
    end if;
    return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes);
  end if;

  if (p_action = 'submit' and e.status = 'pending') or (p_action = 'approve' and e.status = 'approved') then
    return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes, 'durationMinutes', b.duration_minutes);
  end if;

  v_is_free := b.price = 0 and b.student_fee = 0 and b.stripe_payment_intent_id is null;
  v_available := b.status = 'confirmed' and v_now >= b.scheduled_at and v_now < b.scheduled_end
    and b.dispute_status = 'none' and b.settlement_intent is null
    and b.completion_claimed_at is null and b.no_show_claimed_at is null
    and b.reschedule_proposed_at is null
    and (v_is_free or (b.price > 0 and coalesce(left(b.stripe_payment_intent_id, 3) = 'pi_', false)));

  if v_available and (e.id is null or e.original_end = b.scheduled_end) then
    select b.duration_minutes - coalesce(sum(minutes), 0)::int into v_original_minutes
      from public.session_extensions where booking_id = b.id and status = 'approved';
    foreach m in array array[30, 60] loop
      if b.duration_minutes + m <= 480 and v_original_minutes > 0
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
        if v_is_free then
          v_amount := 0;
          v_payout := 0;
        else
          v_amount := round((b.price + b.student_fee) * 100 * m / v_original_minutes);
          v_payout := round(b.tutor_payout_amount * 100 * m / v_original_minutes);
        end if;
        if v_is_free or v_amount between 50 and 99999999 then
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
              case when v_is_free then 0 else round((b.price + b.student_fee) * 100 * p_minutes / v_original_minutes) end,
              case when v_is_free then 0 else round(b.tutor_payout_amount * 100 * p_minutes / v_original_minutes) end)
      returning * into e;
    return jsonb_build_object('id', e.id);
  end if;

  if e.id is null or (e.amount_cents > 0 and e.stripe_payment_intent_id is null) or e.original_end <> b.scheduled_end
    or not v_options @> jsonb_build_array(jsonb_build_object('minutes', e.minutes)) then
    raise exception 'That extra time is no longer available' using errcode = 'P0001';
  end if;

  if p_action = 'submit' and e.status = 'authorizing' then
    update public.session_extensions set status = 'pending' where id = e.id returning * into e;
    perform public.create_notification(b.tutor_id, 'booking', 'Extra time requested',
      format('Your student requested %s more minutes. Open Sessions to respond.', e.minutes),
      jsonb_build_object('bookingId', b.id, 'event', 'session_extension_requested'));
  elsif p_action = 'approve' and e.status = 'pending' then
    update public.bookings set duration_minutes = duration_minutes + e.minutes where id = b.id
      returning duration_minutes into v_duration_minutes;
    update public.session_extensions set
      status = 'approved',
      settled_at = case when amount_cents = 0 and stripe_payment_intent_id is null then v_now else settled_at end
      where id = e.id returning * into e;
    perform public.create_notification(b.student_id, 'booking', 'Extra time approved',
      format('Your tutor added %s minutes to your session.', e.minutes),
      jsonb_build_object('bookingId', b.id));
  else
    raise exception 'This request is no longer open' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', e.id, 'status', e.status, 'minutes', e.minutes,
                            'durationMinutes', coalesce(v_duration_minutes, b.duration_minutes));
end
$$;
revoke all on function public.session_extension_action(uuid, uuid, text, int, uuid) from public, anon, authenticated;
grant execute on function public.session_extension_action(uuid, uuid, text, int, uuid) to service_role;

create or replace function public.due_session_extensions() returns setof public.session_extensions
language sql set search_path = public, pg_temp
as $$
  select e.* from public.session_extensions e join public.bookings b on b.id = e.booking_id
  where (
      e.stripe_payment_intent_id is not null
      and (
        (e.status = 'approved' and e.settled_at is null and b.status in ('completed', 'cancelled', 'no_show'))
        or (e.status <> 'approved' and e.hold_released_at is null and
            (e.status in ('denied', 'expired') or e.original_end <= now()
             or b.status <> 'confirmed' or b.scheduled_end <> e.original_end))
      )
    )
    or (
      e.stripe_payment_intent_id is null
      and e.status in ('authorizing', 'pending')
      and (e.original_end <= now() or b.status <> 'confirmed' or b.scheduled_end <> e.original_end)
    )
  order by coalesce(e.last_attempt_at, e.created_at), e.id
  limit 25
$$;
revoke all on function public.due_session_extensions() from public, anon, authenticated;
grant execute on function public.due_session_extensions() to service_role;
