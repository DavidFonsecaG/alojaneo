-- Google sign-in. Users can authenticate via Google (no local password), so:
--   • password_hash becomes nullable (Google-only accounts have none),
--   • auth_provider records how the account signs in ('password' | 'google'),
--   • google_sub pins the account to a Google identity (unique when present).
-- Existing rows keep password_hash + default to 'password'.

alter table users alter column password_hash drop not null;
alter table users add column if not exists auth_provider text not null default 'password';
alter table users add column if not exists google_sub text;

create unique index if not exists users_google_sub_key
  on users (google_sub) where google_sub is not null;
