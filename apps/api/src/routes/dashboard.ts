import type { FastifyInstance } from "fastify";
import { withTenant } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const isDate = (s: string | undefined): s is string =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// "Today" comes from the client (its local date) so the dashboard agrees with
// the rest of the app; falls back to the server's UTC date.
const resolveToday = (q: { today?: string }) =>
  isDate(q.today) ? q.today : iso(new Date());

// Date range for the occupancy chart's Day / Week / Month toggle, anchored on
// the given day. UTC math keeps it aligned with the DATE columns.
function rangeFor(span: string, today: string): { from: string; to: string } {
  const base = new Date(`${today}T00:00:00Z`);
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const d = base.getUTCDate();
  if (span === "day") {
    const t = iso(new Date(Date.UTC(y, m, d)));
    return { from: t, to: t };
  }
  if (span === "month") {
    return {
      from: iso(new Date(Date.UTC(y, m, 1))),
      to: iso(new Date(Date.UTC(y, m + 1, 0))),
    };
  }
  // week: Monday → Sunday of the current week
  const dow = (new Date(Date.UTC(y, m, d)).getUTCDay() + 6) % 7; // 0 = Monday
  return {
    from: iso(new Date(Date.UTC(y, m, d - dow))),
    to: iso(new Date(Date.UTC(y, m, d - dow + 6))),
  };
}

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  // GET /dashboard — headline cards: room status, arrivals, activity feed.
  app.get("/dashboard", async (req) => {
    const today = resolveToday(req.query as { today?: string });

    return withTenant(req.hotelId, async (tx) => {
      const [counts] = await tx`
        select
          (select count(*)::int from rooms) as total_rooms,
          (select count(distinct rr.room_id)::int
             from reservation_rooms rr
             where rr.status not in ('cancelled', 'no_show')
               and rr.check_in <= ${today} and rr.check_out > ${today}
          ) as occupied_rooms,
          (select count(distinct rr.room_id)::int
             from reservation_rooms rr
             where rr.status = 'checked_in'
               and rr.check_in <= ${today}
          ) as in_house_rooms,
          (select count(*)::int
             from reservation_rooms rr
             where rr.status not in ('cancelled', 'no_show')
               and rr.check_out = ${today}
          ) as departures_today
      `;
      const total = counts.total_rooms ?? 0;
      const occupied = counts.occupied_rooms ?? 0;

      // Money actually collected today (completed payments), with the hotel's
      // prevailing currency from its most recent payment.
      const [revenue] = await tx`
        select
          coalesce(sum(amount_cents) filter (where status = 'completed'), 0)::int
            as cents,
          (select currency from payments order by created_at desc limit 1)
            as currency
        from payments
        where created_at::date = ${today}
      `;

      const arrivingToday = await tx`
        select
          r.id as reservation_id,
          rr.id as reservation_room_id,
          r.booking_ref,
          g.first_name,
          g.last_name,
          rr.check_in,
          rr.status,
          rm.room_number,
          rt.name as room_type_name
        from reservation_rooms rr
        join reservations r on r.id = rr.reservation_id
        join guests g on g.id = r.guest_id
        join rooms rm on rm.id = rr.room_id
        join room_types rt on rt.id = rm.room_type_id
        where rr.check_in = ${today}
          and rr.status not in ('cancelled', 'no_show')
        order by g.last_name, g.first_name
      `;

      // Mirror of arrivingToday for the departures rail — stays whose last
      // night is today (check_out = today), excluding released rooms.
      const departingToday = await tx`
        select
          r.id as reservation_id,
          rr.id as reservation_room_id,
          r.booking_ref,
          g.first_name,
          g.last_name,
          rr.check_out,
          rr.status,
          rm.room_number,
          rt.name as room_type_name
        from reservation_rooms rr
        join reservations r on r.id = rr.reservation_id
        join guests g on g.id = r.guest_id
        join rooms rm on rm.id = rr.room_id
        join room_types rt on rt.id = rm.room_type_id
        where rr.check_out = ${today}
          and rr.status not in ('cancelled', 'no_show')
        order by g.last_name, g.first_name
      `;

      // One row per room, with today's stay (if any) attached, for the room
      // board. The lateral picks the stay covering today — including a same-day
      // departure (check_out = today) — preferring the most recent check-in so a
      // turnover shows the arriving guest. The client derives the display state
      // (in-house / arriving / due-out / dirty / free) from these fields.
      // `occupant_*` is whoever is checked in right now, which on a turnover (or
      // an overstay) is not the stay above: the room isn't free until they leave.
      // The ids let the board act on a stay; `next_check_in` says how long a
      // free room stays free.
      const roomBoard = await tx`
        select
          rm.id as room_id,
          rm.room_number,
          rm.floor,
          rt.name as room_type_name,
          rm.housekeeping_status,
          rm.status as room_status,
          s.status as stay_status,
          s.reservation_id,
          s.reservation_room_id,
          to_char(s.check_in, 'YYYY-MM-DD') as check_in,
          to_char(s.check_out, 'YYYY-MM-DD') as check_out,
          s.first_name as guest_first_name,
          s.last_name as guest_last_name,
          o.reservation_id as occupant_reservation_id,
          o.reservation_room_id as occupant_reservation_room_id,
          o.first_name as occupant_first_name,
          o.last_name as occupant_last_name,
          to_char(o.check_in, 'YYYY-MM-DD') as occupant_check_in,
          to_char(o.check_out, 'YYYY-MM-DD') as occupant_check_out,
          (select to_char(min(rr.check_in), 'YYYY-MM-DD')
             from reservation_rooms rr
             where rr.room_id = rm.id
               and rr.status = 'confirmed'
               and rr.check_in > ${today}
          ) as next_check_in
        from rooms rm
        join room_types rt on rt.id = rm.room_type_id
        left join lateral (
          select rr.status, rr.check_in, rr.check_out,
            rr.reservation_id, rr.id as reservation_room_id,
            g.first_name, g.last_name
          from reservation_rooms rr
          join reservations r on r.id = rr.reservation_id
          join guests g on g.id = r.guest_id
          where rr.room_id = rm.id
            and rr.status not in ('cancelled', 'no_show')
            and rr.check_in <= ${today} and rr.check_out >= ${today}
          order by rr.check_in desc
          limit 1
        ) s on true
        left join lateral (
          select rr.check_in, rr.check_out,
            rr.reservation_id, rr.id as reservation_room_id,
            g.first_name, g.last_name
          from reservation_rooms rr
          join reservations r on r.id = rr.reservation_id
          join guests g on g.id = r.guest_id
          where rr.room_id = rm.id
            and rr.status = 'checked_in'
            and rr.check_in <= ${today}
          order by rr.check_in desc
          limit 1
        ) o on true
        order by rt.name, rm.room_number
      `;

      const recentStatusEvents = await tx`
        select
          rsh.created_at,
          rsh.new_status,
          rm.room_number,
          g.first_name,
          g.last_name
        from reservation_status_history rsh
        join reservation_rooms rr on rr.id = rsh.reservation_room_id
        join rooms rm on rm.id = rr.room_id
        join reservations r on r.id = rr.reservation_id
        join guests g on g.id = r.guest_id
        order by rsh.created_at desc
        limit 8
      `;

      const recentBookings = await tx`
        select r.created_at, g.first_name, g.last_name
        from reservations r
        join guests g on g.id = r.guest_id
        order by r.created_at desc
        limit 8
      `;

      return {
        roomStatus: {
          total,
          occupied,
          available: Math.max(total - occupied, 0),
          inHouse: counts.in_house_rooms ?? 0,
        },
        departuresToday: counts.departures_today ?? 0,
        revenueToday: {
          cents: revenue.cents ?? 0,
          currency: revenue.currency ?? "USD",
        },
        arrivingToday,
        departingToday,
        roomBoard,
        recentStatusEvents,
        recentBookings,
      };
    });
  });

  // GET /dashboard/occupancy?span=day|week|month — per-day occupancy series.
  app.get("/dashboard/occupancy", async (req) => {
    const q = req.query as { span?: string; today?: string };
    const span = q.span === "day" || q.span === "month" ? q.span : "week";
    const { from, to } = rangeFor(span, resolveToday(q));

    return withTenant(req.hotelId, async (tx) => {
      const [tot] = await tx`select count(*)::int as total from rooms`;
      const series = await tx`
        select
          d::date as date,
          (select count(distinct rr.room_id)::int
             from reservation_rooms rr
             where rr.status not in ('cancelled', 'no_show')
               and rr.check_in <= d and rr.check_out > d
          ) as occupied
        from generate_series(${from}::date, ${to}::date, interval '1 day') d
        order by d
      `;
      return { total: tot.total ?? 0, span, series };
    });
  });
}
