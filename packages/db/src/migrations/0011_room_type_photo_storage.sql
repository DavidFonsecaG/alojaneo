-- 0011_room_type_photo_storage.sql
-- Move room-type photos off inline base64 (0006) to object storage (Cloudflare
-- R2). New photos store the public object URL + the storage key (for deletion);
-- existing rows keep their base64 in data_url. Reads coalesce(url, data_url), so
-- both old and new photos serve transparently. When R2 isn't configured the API
-- still writes data_url, so this is backward-compatible either way.
alter table room_type_photos add column if not exists url text;
alter table room_type_photos add column if not exists storage_key text;

-- A photo now has EITHER a url (R2) or data_url (legacy base64), so data_url is
-- no longer required.
alter table room_type_photos alter column data_url drop not null;

-- Table-level grants from 0006 already cover these new columns for app_user.
