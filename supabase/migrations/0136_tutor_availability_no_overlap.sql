begin;

-- btree_gist is already installed by 0063 (its schema may differ across environments).
lock table public.tutor_availability in share row exclusive mode;

-- Merge each connected group of overlaps, keeping its first row and full time coverage.
-- The running maximum also handles windows nested inside a longer window.
with ordered as (
  select *,
    max(end_time) over (
      partition by tutor_id, day_of_week
      order by start_time, created_at, id
      rows between unbounded preceding and 1 preceding
    ) as prior_end
  from public.tutor_availability
), grouped as (
  select *,
    sum(case when prior_end is null or start_time >= prior_end then 1 else 0 end) over (
      partition by tutor_id, day_of_week order by start_time, created_at, id
    ) as window_group
  from ordered
), merged as (
  select id, end_time,
    first_value(id) over (
      partition by tutor_id, day_of_week, window_group order by start_time, created_at, id
    ) as keeper_id,
    max(end_time) over (partition by tutor_id, day_of_week, window_group) as merged_end
  from grouped
), removed as (
  delete from public.tutor_availability as availability
  using merged
  where availability.id = merged.id and merged.id <> merged.keeper_id
)
update public.tutor_availability as availability
set end_time = merged.merged_end
from merged
where availability.id = merged.keeper_id
  and merged.id = merged.keeper_id
  and merged.end_time < merged.merged_end;

-- A fixed date maps time-of-day to a timestamp range without time-zone conversion.
-- Half-open ranges allow existing adjacent windows to remain separate.
alter table public.tutor_availability
  add constraint tutor_availability_no_overlap
  exclude using gist (
    tutor_id with =,
    day_of_week with =,
    tsrange(date '2000-01-01' + start_time, date '2000-01-01' + end_time, '[)') with &&
  );

commit;
