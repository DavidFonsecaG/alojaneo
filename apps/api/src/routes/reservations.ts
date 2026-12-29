import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requirePermission } from "../middleware/requirePermission.js";

const createReservationSchema = z.object({
  guestId: z.string().uuid(),
  rooms: z
    .array(
      z
        .object({
          roomId: z.string().uuid(),
          ratePlanId: z.string().uuid().optional(),
          rateCents: z.number().int().nonnegative(),
          checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
        .refine((r) => r.checkOut > r.checkIn, {
          message: "checkOut must be after checkIn",
        }),
    )
    .min(1),
  source: z.string().optional(),
});

// ── Bulk reservation import (migration off another PMS, e.g. Little Hotelier) ──
// One row = one booking (a reservation "folder"), which may hold several rooms
// — a multi-room booking in the source PMS becomes one reservation with several
// reservation_rooms here, preserving the folder model. For each row the importer
// resolves every room (by number, else an available room of the named type),
// matches/creates the guest by email, and records the source so the rows are
// traceable and re-runs are idempotent (keyed on the source's reservation id).
const RESERVATION_STATUSES = [
  "confirmed",
  "checked_in",
  "checked_out",
  "cancelled",
  "no_show",
] as const;

const importRoomSchema = z
  .object({
    // Assign to a specific room by number, or let the importer pick a free
    // room of this type. At least one is required.
    roomNumber: z.string().min(1).optional(),
    roomTypeName: z.string().min(1).optional(),
    rateCents: z.number().int().nonnegative().default(0),
  })
  .refine((r) => r.roomNumber || r.roomTypeName, {
    message: "roomNumber or roomTypeName is required",
  });

const importRowSchema = z
  .object({
    // The source PMS's reservation id — used to skip rows already imported.
    externalId: z.string().min(1).optional(),
    guest: z.object({
      firstName: z.string().min(1),
      lastName: z.string().optional().default(""),
      email: z.string().email().optional(),
      phone: z.string().optional(),
    }),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    // Booking-level status, applied to every room of the booking.
    status: z.enum(RESERVATION_STATUSES).default("confirmed"),
    // Per-booking sales channel (e.g. the OTA name). Falls back to the
    // batch-level channel when omitted.
    channel: z.string().min(1).optional(),
    rooms: z.array(importRoomSchema).min(1).max(50),
  })
  .refine((r) => r.checkOut > r.checkIn, {
    message: "checkOut must be after checkIn",
  });

const importBodySchema = z.object({
  // Where these came from, stored on reservations.channel (e.g.
  // "little_hotelier"). source defaults to "import".
  channel: z.string().optional(),
  source: z.string().optional(),
  rows: z.array(importRowSchema).min(1).max(2000),
});

// A single import can be a few hundred KB of JSON — lift the 1MB default a bit.
const IMPORT_BODY_LIMIT = 8 * 1024 * 1024;

const updateRoomStatusSchema = z.object({
  status: z.enum([
    "confirmed",
    "checked_in",
    "checked_out",
    "cancelled",
    "no_show",
  ]),
});

const updateRoomDetailsSchema = z
  .object({
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    rateCents: z.number().int().nonnegative().optional(),
  })
  .refine((b) => b.checkIn || b.checkOut || b.rateCents !== undefined, {
    message: "Provide at least one field to update",
  });

const addRoomSchema = z
  .object({
    roomId: z.string().uuid(),
    ratePlanId: z.string().uuid().optional(),
    rateCents: z.number().int().nonnegative(),
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine((r) => r.checkOut > r.checkIn, {
    message: "checkOut must be after checkIn",
  });

const createNoteSchema = z.object({
  body: z.string().min(1),
});

export async function reservationRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);
  // Map HTTP method → reservations permission action (admins bypass):
  // GET=view, POST=create, PATCH/PUT=update, DELETE=cancel.
  app.addHook("preHandler", (req, reply) => {
    const action =
      req.method === "GET"
        ? "view"
        : req.method === "POST"
          ? "create"
          : req.method === "DELETE"
            ? "cancel"
            : "update";
    return requirePermission("reservations", action)(req, reply);
  });

  // POST /reservations — create a reservation with room assignments
  app.post("/reservations", async (req, reply) => {
    const body = createReservationSchema.parse(req.body);
    const totalAmountCents = body.rooms.reduce(
      (sum, r) => sum + r.rateCents,
      0,
    );
    const source = body.source ?? "manual";

    try {
      const result = await withTenant(req.hotelId, async (tx) => {
        // Reject rooms that already have an active booking overlapping the
        // requested dates, so staff get a clear message instead of a raw
        // constraint error. This is the friendly path; the exclusion
        // constraint added in migration 0004 is the real guard that also
        // covers the read-then-write race under the connection pool.
        for (const r of body.rooms) {
          const [conflict] = await tx`
            select 1
            from reservation_rooms
            where room_id = ${r.roomId}
              and status not in ('cancelled', 'no_show')
              and check_in < ${r.checkOut}
              and check_out > ${r.checkIn}
            limit 1
          `;
          if (conflict) {
            throw Object.assign(
              new Error(
                `Room is not available for ${r.checkIn} to ${r.checkOut}`,
              ),
              { statusCode: 409 },
            );
          }
        }

        // Advance the hotel's booking counter atomically (row lock) and use
        // it as this reservation's human-friendly reference.
        const [{ booking_seq }] = await tx`
          update hotels set booking_seq = booking_seq + 1
          where id = ${req.hotelId}
          returning booking_seq
        `;
        const bookingRef = `BK-${booking_seq}`;

        const [reservation] = await tx`
          insert into reservations (hotel_id, guest_id, total_amount_cents, source, created_by, booking_ref)
          values (${req.hotelId}, ${body.guestId}, ${totalAmountCents}, ${source}, ${req.userId}, ${bookingRef})
          returning id, hotel_id, guest_id, total_amount_cents, source, created_by, created_at, booking_ref
        `;

        const rooms = await Promise.all(
          body.rooms.map(
            (r) =>
              tx`
              insert into reservation_rooms (reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status)
              values (${reservation.id}, ${r.roomId}, ${r.ratePlanId ?? null}, ${r.rateCents}, ${r.checkIn}, ${r.checkOut}, 'confirmed')
              returning id, reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status, created_at
            `.then(([row]) => row),
          ),
        );

        return { ...reservation, rooms };
      });

      return reply.code(201).send(result);
    } catch (err) {
      // Friendly pre-check conflict (tagged above), or the exclusion
      // constraint firing on a concurrent/intra-request overlap (23P01).
      if ((err as { statusCode?: number })?.statusCode === 409) {
        return reply.code(409).send({ error: (err as Error).message });
      }
      if ((err as { code?: string })?.code === "23P01") {
        return reply.code(409).send({
          error:
            "One or more rooms are no longer available for the selected dates",
        });
      }
      throw err;
    }
  });

  // POST /reservations/import — bulk-create reservations from another PMS.
  // Each row is handled in its own transaction so one bad row doesn't abort the
  // batch; the response reports per-row outcomes (imported / skipped / error).
  app.post(
    "/reservations/import",
    { bodyLimit: IMPORT_BODY_LIMIT },
    async (req, reply) => {
      const body = importBodySchema.parse(req.body);
      const channel = body.channel ?? "import";
      const source = body.source ?? "import";

      type RowResult = {
        row: number;
        status: "imported" | "skipped" | "error";
        bookingRef?: string;
        reason?: string;
      };
      const results: RowResult[] = [];

      for (let i = 0; i < body.rows.length; i++) {
        const row = body.rows[i];
        // Cancelled / no-show stays don't hold inventory, so they never clash
        // with (or displace) a live booking.
        const blocksAvailability =
          row.status !== "cancelled" && row.status !== "no_show";
        try {
          const outcome = await withTenant<Omit<RowResult, "row">>(
            req.hotelId,
            async (tx) => {
              // Idempotency: skip a row already imported under the same id.
              if (row.externalId) {
                const [dup] = await tx`
                  select booking_ref from reservations
                  where hotel_id = ${req.hotelId}
                    and external_reservation_id = ${row.externalId}
                `;
                if (dup)
                  return {
                    status: "skipped",
                    reason: "Already imported",
                    bookingRef: dup.booking_ref,
                  };
              }

              // Resolve every room of the booking up front. The folder is
              // all-or-nothing: if any room can't be placed, the whole booking
              // is reported (error / skipped) rather than a partial folder.
              const resolved: string[] = [];
              const usedRoomIds = new Set<string>();
              for (const roomReq of row.rooms) {
                let roomId: string;
                if (roomReq.roomNumber) {
                  const [rm] = await tx`
                    select id from rooms
                    where hotel_id = ${req.hotelId}
                      and room_number = ${roomReq.roomNumber}
                  `;
                  if (!rm)
                    return {
                      status: "error",
                      reason: `Room ${roomReq.roomNumber} not found`,
                    };
                  roomId = rm.id as string;
                  if (usedRoomIds.has(roomId))
                    return {
                      status: "error",
                      reason: `Room ${roomReq.roomNumber} is listed twice in this booking`,
                    };
                  if (blocksAvailability) {
                    const [conflict] = await tx`
                      select 1 from reservation_rooms
                      where room_id = ${roomId}
                        and status not in ('cancelled', 'no_show')
                        and check_in < ${row.checkOut}
                        and check_out > ${row.checkIn}
                      limit 1
                    `;
                    if (conflict)
                      return {
                        status: "skipped",
                        reason: `Room ${roomReq.roomNumber} overlaps an existing stay`,
                      };
                  }
                } else {
                  const [rt] = await tx`
                    select id from room_types
                    where hotel_id = ${req.hotelId}
                      and lower(name) = lower(${roomReq.roomTypeName!})
                  `;
                  if (!rt)
                    return {
                      status: "error",
                      reason: `Room type "${roomReq.roomTypeName}" not found`,
                    };
                  if (blocksAvailability) {
                    // A free room of the type, excluding ones already taken by
                    // earlier rooms of THIS booking.
                    const chosen = [...usedRoomIds];
                    const [free] = await tx`
                      select r.id from rooms r
                      where r.hotel_id = ${req.hotelId}
                        and r.room_type_id = ${rt.id}
                        and r.status = 'available'
                        and r.id <> all(${chosen}::uuid[])
                        and r.id not in (
                          select rr.room_id from reservation_rooms rr
                          where rr.check_in < ${row.checkOut}
                            and rr.check_out > ${row.checkIn}
                            and rr.status not in ('cancelled', 'no_show')
                        )
                      limit 1
                    `;
                    if (!free)
                      return {
                        status: "skipped",
                        reason: `No free "${roomReq.roomTypeName}" room for ${row.checkIn}–${row.checkOut}`,
                      };
                    roomId = free.id as string;
                  } else {
                    // Cancelled/no-show: any room of the type will do (it holds
                    // nothing), just so the record has a home.
                    const chosen = [...usedRoomIds];
                    const [any] = await tx`
                      select id from rooms
                      where hotel_id = ${req.hotelId}
                        and room_type_id = ${rt.id}
                        and id <> all(${chosen}::uuid[])
                      limit 1
                    `;
                    if (!any)
                      return {
                        status: "error",
                        reason: `No rooms exist for "${roomReq.roomTypeName}"`,
                      };
                    roomId = any.id as string;
                  }
                }
                resolved.push(roomId);
                usedRoomIds.add(roomId);
              }

              // Match the guest by email within the hotel, else create one.
              let guest: { id: string } | undefined;
              if (row.guest.email) {
                [guest] = await tx`
                  select id from guests
                  where hotel_id = ${req.hotelId} and email = ${row.guest.email}
                `;
              }
              if (!guest) {
                [guest] = await tx`
                  insert into guests (hotel_id, first_name, last_name, email, phone)
                  values (${req.hotelId}, ${row.guest.firstName},
                          ${row.guest.lastName ?? ""}, ${row.guest.email ?? null},
                          ${row.guest.phone ?? null})
                  returning id
                `;
              }

              const totalCents = row.rooms.reduce(
                (sum, r) => sum + r.rateCents,
                0,
              );

              const [{ booking_seq }] = await tx`
                update hotels set booking_seq = booking_seq + 1
                where id = ${req.hotelId}
                returning booking_seq
              `;
              const bookingRef = `BK-${booking_seq}`;

              const [reservation] = await tx`
                insert into reservations
                  (hotel_id, guest_id, total_amount_cents, source, channel,
                   external_reservation_id, created_by, booking_ref)
                values
                  (${req.hotelId}, ${guest!.id}, ${totalCents}, ${source},
                   ${row.channel ?? channel}, ${row.externalId ?? null}, ${req.userId}, ${bookingRef})
                returning id, booking_ref
              `;

              for (let j = 0; j < resolved.length; j++) {
                await tx`
                  insert into reservation_rooms
                    (reservation_id, room_id, rate_cents, check_in, check_out, status)
                  values
                    (${reservation.id}, ${resolved[j]}, ${row.rooms[j].rateCents},
                     ${row.checkIn}, ${row.checkOut}, ${row.status})
                `;
              }

              return { status: "imported", bookingRef: reservation.booking_ref };
            },
          );
          results.push({ row: i, ...outcome });
        } catch (err) {
          // The exclusion constraint fires if a row collides with another row
          // imported earlier in this same batch for the same room/dates.
          if ((err as { code?: string })?.code === "23P01") {
            results.push({
              row: i,
              status: "skipped",
              reason: "Overlaps another stay for this room",
            });
          } else {
            results.push({
              row: i,
              status: "error",
              reason: (err as Error).message,
            });
          }
        }
      }

      return reply.send({
        imported: results.filter((r) => r.status === "imported").length,
        skipped: results.filter((r) => r.status === "skipped").length,
        errors: results.filter((r) => r.status === "error").length,
        results,
      });
    },
  );

  // GET /reservations — list reservations with optional filters
  app.get("/reservations", async (req) => {
    const { status, from, to } = req.query as {
      status?: string;
      from?: string;
      to?: string;
    };

    return withTenant(req.hotelId, async (tx) => {
      // What a booking has paid is payment data, so it follows payments:view
      // even though the list itself only needs reservations:view.
      let canSeePayments = req.role === "admin";
      if (!canSeePayments) {
        const [membership] = await tx`
          select permissions from hotel_users
          where user_id = ${req.userId} and hotel_id = ${req.hotelId}
        `;
        canSeePayments = membership?.permissions?.payments?.view === true;
      }

      const conditions = [tx`1 = 1`];

      if (status) {
        conditions.push(
          tx`r.id in (select rr.reservation_id from reservation_rooms rr where rr.status = ${status})`,
        );
      }
      if (from) {
        conditions.push(
          tx`r.id in (select rr.reservation_id from reservation_rooms rr where rr.check_in >= ${from})`,
        );
      }
      if (to) {
        conditions.push(
          tx`r.id in (select rr.reservation_id from reservation_rooms rr where rr.check_out <= ${to})`,
        );
      }

      const where = conditions.reduce(
        (acc, cond) => tx`${acc} and ${cond}`,
      );

      // Summarise every booking's rooms in a single grouped pass instead of
      // firing a fistful of correlated subqueries per row. The old shape ran
      // room_count, min(check_in), max(check_out) and four more count(*)
      // subqueries for the status rollup — for EVERY reservation — so its
      // cost grew with reservations × reservation_rooms and the list took
      // seconds at real volume. room_agg scans reservation_rooms once,
      // grouping by reservation_id (indexed in migration 0018), and computes
      // all of it with conditional aggregates. RLS is unchanged: the CTE
      // reads reservation_rooms under the same tenant policy, so it only ever
      // aggregates rooms whose reservation is visible to this hotel.
      return tx`
        with room_agg as (
          select
            rr.reservation_id,
            count(*)::int as room_count,
            -- Released rooms don't stretch the stay, unless nothing else is left.
            coalesce(
              min(rr.check_in) filter (where rr.status not in ('cancelled', 'no_show')),
              min(rr.check_in)
            ) as check_in,
            coalesce(
              max(rr.check_out) filter (where rr.status not in ('cancelled', 'no_show')),
              max(rr.check_out)
            ) as check_out,
            count(*) filter (where rr.status = 'checked_in') as checked_in_count,
            count(*) filter (where rr.status = 'confirmed') as confirmed_count,
            count(*) filter (where rr.status = 'checked_out') as checked_out_count,
            count(*) filter (where rr.status = 'no_show') as no_show_count,
            json_agg(
              json_build_object(
                'id', rr.id,
                'room_id', rr.room_id,
                'room_number', rm.room_number,
                'housekeeping_status', rm.housekeeping_status,
                'status', rr.status,
                'check_in', to_char(rr.check_in, 'YYYY-MM-DD'),
                'check_out', to_char(rr.check_out, 'YYYY-MM-DD')
              )
              order by rm.room_number
            ) as rooms
          from reservation_rooms rr
          join rooms rm on rm.id = rr.room_id
          group by rr.reservation_id
        ),
        paid_agg as (
          select p.reservation_id, sum(p.amount_cents)::int as paid_cents
          from payments p
          where p.status = 'completed' and ${canSeePayments}
          group by p.reservation_id
        )
        select
          r.id,
          r.booking_ref,
          r.guest_id,
          r.total_amount_cents,
          r.source,
          r.created_by,
          r.created_at,
          g.first_name as guest_first_name,
          g.last_name as guest_last_name,
          coalesce(agg.room_count, 0) as room_count,
          agg.check_in,
          agg.check_out,
          coalesce(agg.rooms, '[]'::json) as rooms,
          case when ${canSeePayments} then coalesce(paid.paid_cents, 0) end as paid_cents,
          -- The booking follows its rooms that are still live; released rooms
          -- only decide the status once every room is released.
          case
            when agg.checked_in_count > 0 then 'active'
            when agg.room_count is null or agg.confirmed_count > 0 then 'confirmed'
            when agg.checked_out_count > 0 then 'checked_out'
            when agg.no_show_count > 0 then 'no_show'
            else 'cancelled'
          end as status
        from reservations r
        join guests g on g.id = r.guest_id
        left join room_agg agg on agg.reservation_id = r.id
        left join paid_agg paid on paid.reservation_id = r.id
        where ${where}
        order by agg.check_in desc
      `;
    });
  });

  // GET /reservations/timeline — per-room stays overlapping a date window.
  // Powers the room-timeline (tape chart) view. Deliberately windowed: it
  // returns only the reservation_rooms that intersect [from, to), joined with
  // the room number and guest name, so the client fetches just what the
  // visible range needs rather than every reservation plus N detail calls.
  // Static route, so Fastify matches it ahead of "/reservations/:id".
  app.get("/reservations/timeline", async (req) => {
    const q = req.query as { from?: string; to?: string };
    const isDate = (s: string | undefined): s is string =>
      !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

    // Default to a two-week window starting today when unspecified.
    const today = new Date();
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const from = isDate(q.from) ? q.from : iso(today);
    const to = isDate(q.to)
      ? q.to
      : iso(new Date(today.getTime() + 14 * 86_400_000));

    return withTenant(req.hotelId, (tx) => tx`
      select
        rr.id,
        rr.reservation_id,
        rr.room_id,
        rr.rate_cents,
        rr.check_in,
        rr.check_out,
        rr.status,
        rm.room_number,
        g.first_name as guest_first_name,
        g.last_name as guest_last_name
      from reservation_rooms rr
      join rooms rm on rm.id = rr.room_id
      join reservations r on r.id = rr.reservation_id
      join guests g on g.id = r.guest_id
      where rr.status not in ('cancelled', 'no_show')
        and rr.check_in < ${to}
        and rr.check_out > ${from}
      order by rm.room_number, rr.check_in
    `);
  });

  // GET /reservations/:id — get reservation detail with embedded rooms and notes
  app.get("/reservations/:id", async (req, reply) => {
    const { id } = req.params as { id: string };

    const result = await withTenant(req.hotelId, async (tx) => {
      const [reservation] = await tx`
        select
          r.id,
          r.booking_ref,
          r.guest_id,
          r.total_amount_cents,
          r.source,
          r.external_reservation_id,
          r.channel,
          r.created_by,
          r.created_at,
          g.first_name as guest_first_name,
          g.last_name as guest_last_name
        from reservations r
        join guests g on g.id = r.guest_id
        where r.id = ${id}
      `;

      if (!reservation) return null;

      const rooms = await tx`
        select
          rr.id,
          rr.room_id,
          rr.rate_plan_id,
          rr.rate_cents,
          rr.check_in,
          rr.check_out,
          rr.status,
          rr.created_at,
          rm.room_number
        from reservation_rooms rr
        join rooms rm on rm.id = rr.room_id
        where rr.reservation_id = ${id}
      `;

      const notes = await tx`
        select
          rn.id,
          rn.reservation_id,
          rn.user_id,
          rn.body,
          rn.created_at,
          u.email as user_email
        from reservation_notes rn
        join users u on u.id = rn.user_id
        where rn.reservation_id = ${id}
        order by rn.created_at asc
      `;

      return { ...reservation, rooms, notes };
    });

    if (!result) {
      return reply.code(404).send({ error: "Reservation not found" });
    }

    return result;
  });

  // PATCH /reservation-rooms/:id/status — update a single room-stay's status
  app.patch("/reservation-rooms/:id/status", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = updateRoomStatusSchema.parse(req.body);

    const result = await withTenant(req.hotelId, async (tx) => {
      const [current] = await tx`
        select rr.id, rr.status, rr.room_id
        from reservation_rooms rr
        join reservations r on r.id = rr.reservation_id
        where rr.id = ${id}
      `;

      if (!current) return null;

      const oldStatus = current.status;

      const [updated] = await tx`
        update reservation_rooms
        set status = ${body.status}
        where id = ${id}
        returning id, reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status, created_at
      `;

      await tx`
        insert into reservation_status_history (reservation_room_id, old_status, new_status, changed_by)
        values (${id}, ${oldStatus}, ${body.status}, ${req.userId})
      `;

      if (body.status === "checked_out") {
        await tx`
          update rooms
          set housekeeping_status = 'dirty'
          where id = ${current.room_id}
        `;
      }

      return updated;
    });

    if (!result) {
      return reply.code(404).send({ error: "Reservation room not found" });
    }

    return result;
  });

  // PATCH /reservation-rooms/:id — update a room-stay's dates and/or rate.
  // Date changes are re-checked against the room's other active stays (the
  // friendly pre-check), with the exclusion constraint as the real guard.
  app.patch("/reservation-rooms/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = updateRoomDetailsSchema.parse(req.body);

    try {
      const result = await withTenant(req.hotelId, async (tx) => {
        const [current] = await tx`
          select
            rr.id,
            rr.reservation_id,
            rr.room_id,
            to_char(rr.check_in, 'YYYY-MM-DD') as check_in,
            to_char(rr.check_out, 'YYYY-MM-DD') as check_out,
            rr.rate_cents
          from reservation_rooms rr
          join reservations r on r.id = rr.reservation_id
          where rr.id = ${id}
        `;
        if (!current) return null;

        const checkIn = body.checkIn ?? current.check_in;
        const checkOut = body.checkOut ?? current.check_out;
        const rateCents = body.rateCents ?? current.rate_cents;

        if (checkOut <= checkIn) {
          throw Object.assign(new Error("Check-out must be after check-in."), {
            statusCode: 400,
          });
        }

        // Reject overlap with any OTHER active stay of the same room.
        const [conflict] = await tx`
          select 1
          from reservation_rooms
          where room_id = ${current.room_id}
            and id <> ${id}
            and status not in ('cancelled', 'no_show')
            and check_in < ${checkOut}
            and check_out > ${checkIn}
          limit 1
        `;
        if (conflict) {
          throw Object.assign(
            new Error(`Room is not available for ${checkIn} to ${checkOut}`),
            { statusCode: 409 },
          );
        }

        const [updated] = await tx`
          update reservation_rooms
          set check_in = ${checkIn}, check_out = ${checkOut}, rate_cents = ${rateCents}
          where id = ${id}
          returning id, reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status, created_at
        `;

        // Keep the reservation total in sync with its room rates.
        await tx`
          update reservations
          set total_amount_cents = (
            select coalesce(sum(rate_cents), 0)
            from reservation_rooms
            where reservation_id = ${current.reservation_id}
          )
          where id = ${current.reservation_id}
        `;

        return updated;
      });

      if (!result) {
        return reply.code(404).send({ error: "Reservation room not found" });
      }
      return result;
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode;
      if (code === 409 || code === 400) {
        return reply.code(code).send({ error: (err as Error).message });
      }
      if ((err as { code?: string })?.code === "23P01") {
        return reply.code(409).send({
          error: "Room is no longer available for the selected dates",
        });
      }
      throw err;
    }
  });

  // POST /reservations/:id/rooms — add a room-stay to an existing reservation
  app.post("/reservations/:id/rooms", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = addRoomSchema.parse(req.body);

    try {
      const result = await withTenant(req.hotelId, async (tx) => {
        const [reservation] = await tx`
          select id from reservations where id = ${id}
        `;
        if (!reservation) return null;

        const [conflict] = await tx`
          select 1
          from reservation_rooms
          where room_id = ${body.roomId}
            and status not in ('cancelled', 'no_show')
            and check_in < ${body.checkOut}
            and check_out > ${body.checkIn}
          limit 1
        `;
        if (conflict) {
          throw Object.assign(
            new Error(
              `Room is not available for ${body.checkIn} to ${body.checkOut}`,
            ),
            { statusCode: 409 },
          );
        }

        const [room] = await tx`
          insert into reservation_rooms (reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status)
          values (${id}, ${body.roomId}, ${body.ratePlanId ?? null}, ${body.rateCents}, ${body.checkIn}, ${body.checkOut}, 'confirmed')
          returning id, reservation_id, room_id, rate_plan_id, rate_cents, check_in, check_out, status, created_at
        `;

        await tx`
          update reservations
          set total_amount_cents = (
            select coalesce(sum(rate_cents), 0)
            from reservation_rooms where reservation_id = ${id}
          )
          where id = ${id}
        `;

        return room;
      });

      if (!result) {
        return reply.code(404).send({ error: "Reservation not found" });
      }
      return reply.code(201).send(result);
    } catch (err) {
      if ((err as { statusCode?: number })?.statusCode === 409) {
        return reply.code(409).send({ error: (err as Error).message });
      }
      if ((err as { code?: string })?.code === "23P01") {
        return reply.code(409).send({
          error: "Room is no longer available for the selected dates",
        });
      }
      throw err;
    }
  });

  // DELETE /reservation-rooms/:id — remove a room-stay (not the last one)
  app.delete("/reservation-rooms/:id", async (req, reply) => {
    const { id } = req.params as { id: string };

    const result = await withTenant(req.hotelId, async (tx) => {
      const [current] = await tx`
        select rr.id, rr.reservation_id
        from reservation_rooms rr
        join reservations r on r.id = rr.reservation_id
        where rr.id = ${id}
      `;
      if (!current) return { notFound: true as const };

      const [{ count }] = await tx`
        select count(*)::int as count
        from reservation_rooms
        where reservation_id = ${current.reservation_id}
      `;
      if (count <= 1) return { lastRoom: true as const };

      await tx`delete from reservation_rooms where id = ${id}`;
      await tx`
        update reservations
        set total_amount_cents = (
          select coalesce(sum(rate_cents), 0)
          from reservation_rooms where reservation_id = ${current.reservation_id}
        )
        where id = ${current.reservation_id}
      `;
      return { ok: true as const };
    });

    if ("notFound" in result) {
      return reply.code(404).send({ error: "Reservation room not found" });
    }
    if ("lastRoom" in result) {
      return reply
        .code(400)
        .send({ error: "A reservation must have at least one room." });
    }
    return reply.code(204).send();
  });

  // POST /reservations/:id/notes — add a note to a reservation
  app.post("/reservations/:id/notes", async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = createNoteSchema.parse(req.body);

    const result = await withTenant(req.hotelId, async (tx) => {
      const [reservation] = await tx`
        select id from reservations where id = ${id}
      `;

      if (!reservation) return null;

      const [note] = await tx`
        insert into reservation_notes (reservation_id, user_id, body)
        values (${id}, ${req.userId}, ${body.body})
        returning id, reservation_id, user_id, body, created_at
      `;

      return note;
    });

    if (!result) {
      return reply.code(404).send({ error: "Reservation not found" });
    }

    return reply.code(201).send(result);
  });
}
