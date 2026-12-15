-- 0137_invite_code_rate_limit.sql — stop keying signed-out signup checks on caller-settable IP headers (AMB-04).
--
-- check_invite_code and check_signup_email previously derived their signed-out rate-limit key from
-- request.headers (cf-connecting-ip, then the first x-forwarded-for entry). Any caller could spoof
-- those headers to get a fresh 30-request bucket per request.
--
-- Key signed-in callers on auth.uid() (verified JWT) and all signed-out callers on a single 'anon'
-- bucket, ignoring request headers completely. Both RPCs are best-effort pre-signup hints (claim_invite
-- and the auth.users trigger remain authoritative if the signed-out bucket is saturated).

create or replace function public.enforce_signup_check_rate_limit()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  client text := coalesce('user:' || auth.uid()::text, 'anon');
  recent int;
begin
  perform pg_advisory_xact_lock(hashtextextended(client, 50));

  delete from public.invite_code_checks where checked_at < now() - interval '1 hour';

  select count(*) into recent
    from public.invite_code_checks
   where client_key = client
     and checked_at > now() - interval '10 minutes';

  if recent >= 30 then
    raise exception 'Too many invite code checks. Try again in a few minutes.'
      using errcode = 'P0001', hint = 'rate_limited';
  end if;

  insert into public.invite_code_checks (client_key) values (client);
end;
$$;
revoke all on function public.enforce_signup_check_rate_limit() from public, anon, authenticated;

create or replace function public.check_invite_code(p_code text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.enforce_signup_check_rate_limit();
  return exists (
    select 1
      from public.invite_codes
     where code = upper(trim(coalesce(p_code, '')))
  );
end;
$$;
revoke all on function public.check_invite_code(text) from public;
grant execute on function public.check_invite_code(text) to anon, authenticated;

create or replace function public.check_signup_email(p_email text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  blocked public.blocked_signup_emails%rowtype;
begin
  perform public.enforce_signup_check_rate_limit();

  select *
    into blocked
    from public.blocked_signup_emails
   where email_hash in (
     public.signup_email_hash(p_email),
     public.canonical_email_hash(p_email)
   )
   order by created_at desc
   limit 1;
  if not found then
    return true;
  end if;

  if not exists (
    select 1
      from public.content_reports r
     where r.target_kind = 'user'
       and r.target_user_id = blocked.user_id
       and r.auto_flagged
       and r.status = 'open'
  ) then
    begin
      insert into public.content_reports (
        reporter_id, auto_flagged, target_kind, target_user_id, reason, detail
      )
      values (
        null, true, 'user', blocked.user_id, 'other',
        'A ' || blocked.status::text || ' account''s email tried to sign up again.'
      );
    exception when others then
      raise warning 'check_signup_email: could not flag blocked email: %', sqlerrm;
    end;
  end if;
  return false;
end;
$$;
revoke all on function public.check_signup_email(text) from public;
grant execute on function public.check_signup_email(text) to anon, authenticated;
