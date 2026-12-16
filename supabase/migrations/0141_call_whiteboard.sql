create table public.call_whiteboard_strokes (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  color text not null check (color in ('ink', 'blue', 'red')),
  points jsonb not null check (
    case when jsonb_typeof(points) = 'array' then
      jsonb_array_length(points) between 2 and 512
      and jsonb_array_length(points) % 2 = 0
      and not jsonb_path_exists(points, 'strict $[*] ? (@.type() != "number" || @ < 0 || @ > 1)')
    else false end
  )
);

create index call_whiteboard_booking_strokes on public.call_whiteboard_strokes (booking_id, id);
alter table public.call_whiteboard_strokes enable row level security;

revoke all on public.call_whiteboard_strokes from public, anon, authenticated;
grant select on public.call_whiteboard_strokes to authenticated;
grant insert (booking_id, color, points) on public.call_whiteboard_strokes to authenticated;

create policy call_whiteboard_participants on public.call_whiteboard_strokes
  for all to authenticated
  using (
    exists (
      select 1 from public.bookings b
      where b.id = booking_id
        and (select auth.uid()) in (b.student_id, b.tutor_id)
        and b.session_type = 'video' and b.status = 'confirmed'
        and b.video_link_sent_at is not null and b.daily_room_deleted_at is null
        and b.daily_room_name is not null and b.meeting_link is not null
        and floor(extract(epoch from statement_timestamp())) between
          floor(extract(epoch from b.scheduled_at - interval '1 hour')) and
          floor(extract(epoch from b.scheduled_at + make_interval(mins => b.duration_minutes + 30)))
    )
  );

alter publication supabase_realtime add table public.call_whiteboard_strokes;
