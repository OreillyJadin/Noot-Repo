create table public.conversation_clears (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  cleared_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index conversation_clears_user_id_idx on public.conversation_clears (user_id);

create function public.stamp_conversation_cleared_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.cleared_at := now();
  return new;
end;
$$;

create trigger stamp_conversation_cleared_at
  before insert or update on public.conversation_clears
  for each row execute function public.stamp_conversation_cleared_at();

alter table public.conversation_clears enable row level security;

create policy conversation_clears_select on public.conversation_clears
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy conversation_clears_insert on public.conversation_clears
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.kind = 'direct'
        and (c.student_id = (select auth.uid()) or c.tutor_id = (select auth.uid()))
    )
  );

create policy conversation_clears_update on public.conversation_clears
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.kind = 'direct'
        and (c.student_id = (select auth.uid()) or c.tutor_id = (select auth.uid()))
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.kind = 'direct'
        and (c.student_id = (select auth.uid()) or c.tutor_id = (select auth.uid()))
    )
  );

create policy conversation_clears_delete on public.conversation_clears
  for delete to authenticated
  using (user_id = (select auth.uid()));
