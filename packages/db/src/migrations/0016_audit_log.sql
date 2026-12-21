-- Platform activity/audit log. One compact row per meaningful event (hotel
-- created/updated/suspended/deleted, user added, new signup). Display fields are
-- denormalized (actor_email, target_label) so the log is a stable historical
-- snapshot and reads with no joins. Not tenant-scoped (platform-global), so NO
-- row-level security — read/written via sqlUnscoped by the owner console.
--
-- Retention is enforced opportunistically in the app (rows older than ~90 days
-- are pruned), so storage stays bounded and tiny.

create table if not exists audit_events (
  id           uuid primary key default gen_random_uuid(),
  actor_type   text not null default 'system', -- 'platform_owner' | 'system'
  actor_id     uuid,
  actor_email  text,
  action       text not null,                   -- e.g. 'hotel.suspended'
  target_type  text,                            -- e.g. 'hotel' | 'user'
  target_id    uuid,
  target_label text,                            -- snapshot name/email for display
  metadata     jsonb,
  created_at   timestamptz not null default now()
);

create index if not exists audit_events_created_at_idx
  on audit_events (created_at desc);

grant select, insert, update, delete on audit_events to app_user;
