create table public.video_share_links (
  code text primary key check (code ~ '^[A-Za-z0-9]{22}$'),
  join_url text not null,
  expires_at timestamptz not null
);

alter table public.video_share_links enable row level security;
create policy video_share_links_deny_clients on public.video_share_links
  as restrictive for all to anon, authenticated
  using (false) with check (false);
revoke all on public.video_share_links from public, anon, authenticated;
grant select, insert, delete on public.video_share_links to service_role;

select cron.schedule(
  'delete-expired-video-share-links', '*/5 * * * *',
  $$delete from public.video_share_links where expires_at <= now()$$
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('email-assets', 'email-assets', true, 262144, array['image/png']);
