alter policy reviews_select on public.reviews
  using ((select public.is_admin()));

-- Rating prompts only need to know which sessions the caller has already rated.
create function public.my_rated_booking_ids(p_booking_ids uuid[])
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select r.booking_id
  from public.reviews r
  where (select public.is_active_user())
    and r.reviewer_id = (select auth.uid())
    and r.booking_id = any(p_booking_ids);
$$;

revoke all on function public.my_rated_booking_ids(uuid[]) from public, anon;
grant execute on function public.my_rated_booking_ids(uuid[]) to authenticated;

create or replace view public.tutor_public_profiles
  with (security_barrier = true, security_invoker = false)
as
select
  u.id,
  u.first_name,
  u.last_name,
  u.year,
  u.major,
  u.avatar_url,
  tp.bio,
  tp.subjects,
  tp.hourly_rate,
  case when (select public.is_admin()) then (
    select avg(r.rating) from public.reviews r
    where r.subject_user_id = u.id and r.approval_status = 'approved'
  ) end::numeric(3,2) as rating_avg,
  tp.total_sessions,
  tp.verified_grade,
  (tp.grades_verified_at is not null) as grades_verified,
  tp.approval_status,
  case when s.requests >= 3 then round(100.0 * s.responded / s.requests)::int end as response_rate,
  case when s.requests >= 3 then s.median_response_minutes end as response_median_minutes
from public.users u
join public.tutor_profiles tp on tp.user_id = u.id
left join public.tutor_response_stats s on s.tutor_id = u.id
where ((select public.is_active_user()) or u.id = (select auth.uid()))
  and not public.is_blocked_between((select auth.uid()), u.id)
  and (
    (tp.approval_status = 'approved' and u.deleted_at is null and u.status = 'active')
    or u.id = (select auth.uid())
  );
