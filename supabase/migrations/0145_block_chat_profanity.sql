drop trigger messages_content_filter on public.messages;
create trigger messages_content_filter
  before insert or update of content on public.messages
  for each row execute function public.reject_blocked_content('content');

drop trigger messages_flag_profanity on public.messages;
drop function public.flag_profane_message();
drop function public.reject_zero_tolerance_message();

comment on table public.blocked_terms is
  'Single source of truth for the content filter. Matched case-insensitively on word boundaries. Slurs, harassment and profanity are blocked in chat and other filtered text. Admin-managed; never client-writable.';
