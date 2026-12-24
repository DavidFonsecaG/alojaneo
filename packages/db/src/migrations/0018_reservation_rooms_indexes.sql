-- 0018_reservation_rooms_indexes.sql
-- Performance indexes for the staff reservations list.
--
-- GET /reservations summarises every booking from its rooms — room_count,
-- earliest check-in, latest check-out and a status rollup — all grouped by
-- reservation_id. reservation_rooms had no index on reservation_id at all
-- (the only indexes were the primary key on id and the GiST exclusion
-- constraint on room_id + daterange), so that grouping — and the many
-- `where reservation_id = …` lookups elsewhere (the detail endpoint, the
-- running-total recompute on every room edit, and the RLS policy's
-- reservation lookup) — fell back to sequential scans that grew with the
-- whole table. At real volume (hundreds of bookings, each with several
-- rooms) the list took seconds. A plain b-tree on reservation_id turns every
-- one of those into an index lookup.
create index if not exists reservation_rooms_reservation_id_idx
  on reservation_rooms (reservation_id);

-- The date-window reads — the timeline (tape chart) and the list's from/to
-- filters — select the room-stays whose [check_in, check_out) intersects a
-- range. A composite b-tree on (check_in, check_out) lets those range scans
-- use an index instead of scanning the table. (The exclusion constraint's
-- GiST index is keyed on room_id first, so it doesn't serve a plain date
-- range that isn't scoped to a single room.)
create index if not exists reservation_rooms_check_in_check_out_idx
  on reservation_rooms (check_in, check_out);
