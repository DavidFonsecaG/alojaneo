-- Tighten reservation_rooms tenant isolation (security audit L1).
--
-- The original WITH CHECK only verified that the *parent reservation* is visible
-- under the current tenant. But room_id is a plain FK (FK checks bypass RLS), so
-- a staff user who knew another hotel's room UUID could attach a cross-tenant
-- room to their own reservation. Add a room-visibility check: `rooms` is itself
-- RLS-scoped, so `exists(select 1 from rooms where id = room_id)` is only true
-- when the room belongs to the current tenant.

drop policy if exists reservation_rooms_tenant_isolation on reservation_rooms;

create policy reservation_rooms_tenant_isolation on reservation_rooms
  using (
    exists (
      select 1 from reservations
      where reservations.id = reservation_rooms.reservation_id
    )
  )
  with check (
    exists (
      select 1 from reservations
      where reservations.id = reservation_rooms.reservation_id
    )
    and exists (
      select 1 from rooms
      where rooms.id = reservation_rooms.room_id
    )
  );
