-- A tutor's star average is hidden from students and tutors until it rests on at least 3
-- approved reviews.
--
-- With one or two reviews the average gives the individual ratings away (one review: the
-- average IS that student's rating), which defeats 0132 (reviews are admin-only). The public
-- view now returns rating_avg as null below 3 approved reviews; an admin still gets the number.
-- Students and tutors get the average worked out from the approved reviews themselves rather than
-- the stored column, so the moment a third review is approved they cannot briefly read the old
-- two-review average before moderate-review refreshes the column.
-- tutor_profiles.rating_avg itself is unchanged, and so is how moderate-review maintains it.
--
-- Same view as 0127 except for the rating_avg column.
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
  (case
    when (select public.is_admin()) then tp.rating_avg
    else (select avg(r.rating) from public.reviews r
          where r.subject_user_id = u.id and r.approval_status = 'approved'
          having count(*) >= 3)
  end)::numeric(3,2) as rating_avg,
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

alter view public.tutor_public_profiles owner to postgres;
revoke all on public.tutor_public_profiles from public, anon;
grant select on public.tutor_public_profiles to authenticated, service_role;
