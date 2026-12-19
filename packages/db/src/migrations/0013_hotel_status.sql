-- Platform owners can suspend a hotel from the admin panel. A suspended hotel:
--   • cannot issue new staff logins (auth blocks it), and
--   • disappears from the public booking engine (slug lookups require 'active').
-- Existing JWTs keep working until they expire (24h) — suspension gates new
-- sessions and the public site, not already-open ones.

alter table hotels add column if not exists status text not null default 'active';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'hotels_status_check'
  ) then
    alter table hotels
      add constraint hotels_status_check check (status in ('active', 'suspended'));
  end if;
end $$;
