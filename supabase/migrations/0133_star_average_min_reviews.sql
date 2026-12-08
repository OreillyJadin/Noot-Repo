-- A tutor's star average is hidden from students and tutors until it rests on at least 3
-- approved reviews.
--
-- With one or two reviews the average gives the individual ratings away (one review: the
-- average IS that student's rating), which defeats 0132 (reviews are admin-only).
--
-- Two parts:
--  1. The public view works the average out from the approved reviews themselves. An admin
--     always gets it; everyone else gets it only once there are 3 approved reviews, and null
--     below that. Nothing is cached, so the number follows approvals and rejections at once.
--  2. The stored copy, tutor_profiles.rating_avg, is retired: a tutor can read their own
--     tutor_profiles row, so a stored average was readable there (and guessable through
--     protect_tutor_approval, which compares a submitted value with the stored one) however
--     the view behaved. The column stays, so existing clients selecting it keep working, but
--     it is emptied here and a trigger keeps it null whoever writes it. The emptied values
--     are first copied to tutor_rating_avg_backup_0133 (admin-only).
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
  (select avg(r.rating) from public.reviews r
    where r.subject_user_id = u.id and r.approval_status = 'approved'
    having count(*) >= 3 or (select public.is_admin()))::numeric(3,2) as rating_avg,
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

create or replace function public.retire_tutor_rating_avg()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  NEW.rating_avg := null;
  return NEW;
end;
$$;

-- Named to fire after protect_tutor_approval_trg (BEFORE triggers run in name order), so a
-- tutor trying to set the column still gets that guard's refusal.
drop trigger if exists retire_rating_avg_trg on public.tutor_profiles;
create trigger retire_rating_avg_trg
  before insert or update on public.tutor_profiles
  for each row execute function public.retire_tutor_rating_avg();

-- Keep the averages that are about to be emptied, so the wipe can be undone. Admins can read
-- the copy; students and tutors cannot read or write it.
-- To restore (in a new migration): drop trigger retire_rating_avg_trg on public.tutor_profiles;
-- then update public.tutor_profiles tp set rating_avg = b.rating_avg
--   from public.tutor_rating_avg_backup_0133 b where b.user_id = tp.user_id;
-- and put back the 0127 definition of tutor_public_profiles if the view should read the column.
create table if not exists public.tutor_rating_avg_backup_0133 (
  user_id      uuid primary key references public.users(id) on delete cascade,
  rating_avg   numeric(3,2) not null,
  backed_up_at timestamptz not null default now()
);
alter table public.tutor_rating_avg_backup_0133 enable row level security;
revoke all on public.tutor_rating_avg_backup_0133 from public, anon, authenticated;
grant select on public.tutor_rating_avg_backup_0133 to authenticated;
grant all on public.tutor_rating_avg_backup_0133 to service_role;
drop policy if exists tutor_rating_avg_backup_0133_admin_select on public.tutor_rating_avg_backup_0133;
create policy tutor_rating_avg_backup_0133_admin_select on public.tutor_rating_avg_backup_0133
  for select to authenticated using ((select public.is_admin()));
-- Same wall as every other table (0051): a suspended or banned account reads nothing.
drop policy if exists active_user_only on public.tutor_rating_avg_backup_0133;
create policy active_user_only on public.tutor_rating_avg_backup_0133 as restrictive for all to authenticated
  using ((select public.is_active_user())) with check ((select public.is_active_user()));

insert into public.tutor_rating_avg_backup_0133 (user_id, rating_avg)
select user_id, rating_avg from public.tutor_profiles where rating_avg is not null
on conflict (user_id) do nothing;

update public.tutor_profiles set rating_avg = null where rating_avg is not null;

comment on column public.tutor_profiles.rating_avg is
  'Retired (0133): always null. The star average is computed from approved reviews in tutor_public_profiles.';
