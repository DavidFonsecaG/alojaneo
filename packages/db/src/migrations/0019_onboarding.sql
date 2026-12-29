-- Setup checklist for new hotels.
--
-- Whether a step is done is always read from the hotel's real data, so only
-- what can't be derived is stored: optional steps the hotel skipped, and when
-- the checklist was dismissed or first finished. One row per hotel, created the
-- first time there is something to store. Whether the panel is open is a
-- per-user choice and stays in the browser.

create table if not exists onboarding_state (
  hotel_id uuid primary key references hotels(id) on delete cascade,
  skipped_steps text[] not null default '{}',
  dismissed_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Same tenant-isolation contract as every other tenant-scoped table.
alter table onboarding_state enable row level security;
drop policy if exists onboarding_state_tenant_isolation on onboarding_state;
create policy onboarding_state_tenant_isolation on onboarding_state
  using (hotel_id = nullif(current_setting('app.current_hotel_id', true), '')::uuid)
  with check (hotel_id = nullif(current_setting('app.current_hotel_id', true), '')::uuid);

grant select, insert, update, delete on onboarding_state to app_user;
