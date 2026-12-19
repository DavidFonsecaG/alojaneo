-- Global, platform-wide settings managed from the admin (owner) panel. A single
-- row (id = 1). Not tenant-scoped, so NO row-level security — it is read/written
-- via sqlUnscoped, like the hotels/users tables. app_user gets explicit grants.
--   signups_open      — when false, POST /auth/signup is refused (closed beta).
--   default_currency  — currency applied to newly created hotels.
--   announcement      — optional site-wide banner text (null = none).

create table if not exists platform_settings (
  id              integer primary key default 1 check (id = 1),
  signups_open    boolean not null default true,
  default_currency text not null default 'USD',
  announcement    text,
  updated_at      timestamptz not null default now()
);

-- Seed the single settings row (no-op if it already exists).
insert into platform_settings (id) values (1) on conflict (id) do nothing;

grant select, insert, update, delete on platform_settings to app_user;
