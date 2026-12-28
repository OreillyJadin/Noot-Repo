create or replace function public.notify_on_session_completed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_course text := nullif(btrim(new.subject), '');
  v_tutor text;
begin
  if not exists (
    select 1 from public.reviews
    where booking_id = new.id and reviewer_id = new.student_id
  ) and not exists (
    select 1 from public.notifications
    where user_id = new.student_id and type = 'booking'
      and data @> jsonb_build_object('bookingId', new.id, 'event', 'rate_session')
  ) then
    select nullif(btrim(first_name), '') into v_tutor from public.users where id = new.tutor_id;
    perform public.create_notification(
      new.student_id, 'booking', 'How was your session?',
      format('Your %ssession%s is complete. Tap to rate/review your experience.',
        coalesce(v_course || ' ', ''), coalesce(' with ' || v_tutor, '')),
      jsonb_build_object('bookingId', new.id, 'event', 'rate_session')
    );
  end if;
  return new;
end;
$$;
revoke all on function public.notify_on_session_completed() from public, anon, authenticated;

create or replace function public.publish_video_room(p_booking uuid, p_scheduled_at timestamptz, p_room text, p_url text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  b public.bookings;
  v_conversation uuid;
  v_body text;
  v_time text;
  v_notice text;
begin
  update public.bookings set meeting_link = p_url, video_link_sent_at = now()
  where id = p_booking and scheduled_at = p_scheduled_at and daily_room_name = p_room
    and video_link_sent_at is null and daily_room_deleted_at is null
    and session_type = 'video' and status = 'confirmed'
    and (stripe_payment_intent_id is not null or (price = 0 and student_fee = 0))
    and scheduled_at <= now() + interval '1 hour'
    and scheduled_at + duration_minutes * interval '1 minute' > now()
  returning * into b;
  if not found then return false; end if;

  v_time := to_char(b.scheduled_at at time zone 'America/Chicago', 'FMHH12:MI AM');
  v_body := format('Your video session for %s starts at %s Chicago time. Meeting code: %s. Tap "Join video session" on the session to join.',
    b.subject, v_time, upper(p_room));
  if not exists (select 1 from public.user_blocks
    where (blocker_id = b.student_id and blocked_id = b.tutor_id)
       or (blocker_id = b.tutor_id and blocked_id = b.student_id)) then
    insert into public.conversations(student_id, tutor_id) values (b.student_id, b.tutor_id)
    on conflict (student_id, tutor_id) do update set student_id = excluded.student_id
    returning id into v_conversation;
    insert into public.messages(conversation_id, sender_id, content, is_system)
      values (v_conversation, b.tutor_id, v_body, true);
  end if;
  v_notice := format('Your private Noot video session scheduled for %s CT is ready. Join from your session page.', v_time);
  perform public.create_notification(b.student_id, 'booking', 'Video session ready',
    v_notice, jsonb_build_object('bookingId', b.id));
  perform public.create_notification(b.tutor_id, 'booking', 'Video session ready',
    v_notice, jsonb_build_object('bookingId', b.id));
  return true;
end;
$$;
revoke all on function public.publish_video_room(uuid, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.publish_video_room(uuid, timestamptz, text, text) to service_role;
