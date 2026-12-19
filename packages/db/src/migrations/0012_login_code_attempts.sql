-- 0012_login_code_attempts.sql
-- Cap guesses on the 6-digit email codes: track failed attempts per code so a
-- code can be burned after a few wrong tries, making the 1e6 space unbruteable
-- within its 10-minute TTL. See lib/loginCode.ts (consumeLoginCode).
alter table login_codes add column if not exists attempts integer not null default 0;
