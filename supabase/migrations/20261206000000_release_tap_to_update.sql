-- A release a phone takes over the air now says "Tap to install it now." and links to /?update=1,
-- which the app reads as: download the update and restart into it. It used to say "Close Huddle and
-- open it again", which took two cold starts (the first only downloads the update) and did nothing
-- when tapped. Builds older than this link just open the home screen, as '/' did.
--
-- Same function as 20261204000000_release_notifications.sql apart from those two values.

create or replace function public.announce_release(secret text, ver text, runtime text, link text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if coalesce(announce_release.secret, '') = '' or not exists (
    select 1 from vault.decrypted_secrets
    where name = 'release_announce_secret'
      -- Compare digests so the check doesn't leak how much of the secret matched.
      and extensions.digest(decrypted_secret, 'sha256') = extensions.digest(announce_release.secret, 'sha256')
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if link is null or link !~ ('^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/tag/v' || replace(ver, '.', '\.') || '$') then
    raise exception 'The link must be this version''s GitHub release page' using errcode = 'P0001';
  end if;

  insert into releases (version, runtime_version, url) values (ver, runtime, link) on conflict (version) do nothing;
  if not found then return 0; end if;

  insert into notifications (user_id, kind, title, body, url, push_status)
  select d.user_id, 'app_release',
         case when ota then 'Huddle ' || ver || ' is ready' else 'Huddle ' || ver || ' needs a new download' end,
         case when ota then 'Tap to install it now.'
              else 'Tap to download the new app and install it over this one.' end,
         case when ota then '/?update=1' else link end,
         case when push_enabled(d.user_id, 'app_release') then 'pending' else 'skipped' end
  from (
    select distinct on (user_id) user_id, runtime_version is not distinct from runtime as ota
    from push_tokens
    where platform = 'android'
    order by user_id, updated_at desc
  ) d;
  get diagnostics n = row_count;

  update releases set notified = n where version = ver;
  return n;
end $$;
