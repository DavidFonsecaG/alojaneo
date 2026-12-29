import { describe, it, expect, beforeAll } from "vitest";
import { buildApp } from "../apps/api/src/index.js";
import { signupHotel } from "./helpers.js";
import type { FastifyInstance } from "fastify";

// The dashboard room board + arrivals/departures rail. Exercises the new
// GET /dashboard fields (roomBoard, departingToday) against the real DB with a
// deliberately mixed set of stays: in-house, arriving, due-out, and a free but
// dirty room — the four states the board distinguishes.
describe("dashboard room board + departures", () => {
  let app: FastifyInstance;
  let token: string;
  let auth: { authorization: string };

  // UTC-midnight date offsets, so the test controls "today".
  const d = (offset: number) => {
    const x = new Date();
    x.setUTCHours(0, 0, 0, 0);
    x.setUTCDate(x.getUTCDate() + offset);
    return x.toISOString().slice(0, 10);
  };
  const yesterday = d(-1);
  const theDay = d(0);
  const tomorrow = d(1);

  const rooms: Record<string, string> = {}; // room_number -> id

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
    const ts = Date.now();

    const signup = await signupHotel(app, {
      hotelName: "Board Test Hotel",
      email: `board-${ts}@test.com`,
      password: "password123",
    });
    token = signup.token;
    auth = { authorization: `Bearer ${token}` };

    const rt = await app.inject({
      method: "POST",
      url: "/room-types",
      headers: auth,
      payload: { name: "Standard", maxOccupancy: 2 },
    });
    const roomTypeId = JSON.parse(rt.body).id;

    for (const n of ["301", "302", "303", "304"]) {
      const r = await app.inject({
        method: "POST",
        url: "/rooms",
        headers: auth,
        payload: { roomTypeId, roomNumber: n },
      });
      rooms[n] = JSON.parse(r.body).id;
    }

    const guest = await app.inject({
      method: "POST",
      url: "/guests",
      headers: auth,
      payload: { firstName: "Board", lastName: "Tester" },
    });
    const guestId = JSON.parse(guest.body).id;

    const book = (roomId: string, checkIn: string, checkOut: string) =>
      app.inject({
        method: "POST",
        url: "/reservations",
        headers: auth,
        payload: {
          guestId,
          rooms: [{ roomId, rateCents: 10000, checkIn, checkOut }],
        },
      });

    // 301: in-house (spans today), 302: arriving today, 303: due out today.
    await book(rooms["301"], yesterday, tomorrow);
    await book(rooms["302"], theDay, tomorrow);
    await book(rooms["303"], yesterday, theDay);
    // 304: no stay, but flagged dirty.
    await app.inject({
      method: "PATCH",
      url: `/rooms/${rooms["304"]}/housekeeping`,
      headers: auth,
      payload: { status: "dirty" },
    });
  });

  it("returns a room board with the right per-room state", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/dashboard?today=${theDay}`,
      headers: auth,
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);

    expect(body.roomStatus.total).toBe(4);
    // Occupied today = spanning stays only (303 checks out today → released).
    expect(body.roomStatus.occupied).toBe(2);

    const board: Record<string, (typeof body.roomBoard)[number]> = {};
    for (const r of body.roomBoard) board[r.room_number] = r;
    expect(Object.keys(board).length).toBe(4);

    // 301 in-house: stay spans today, neither endpoint is today.
    expect(board["301"].stay_status).toBe("confirmed");
    expect(board["301"].check_in).toBe(yesterday);
    expect(board["301"].check_out).toBe(tomorrow);
    expect(board["301"].guest_last_name).toBe("Tester");

    // 302 arriving: check-in is today.
    expect(board["302"].check_in).toBe(theDay);

    // 303 due out: check-out is today.
    expect(board["303"].check_out).toBe(theDay);

    // 304 free + dirty: no stay attached, housekeeping flagged.
    expect(board["304"].stay_status).toBeNull();
    expect(board["304"].housekeeping_status).toBe("dirty");
  });

  it("lists today's arrivals and departures", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/dashboard?today=${theDay}`,
      headers: auth,
    });
    const body = JSON.parse(res.body);

    expect(body.arrivingToday.map((a: { room_number: string }) => a.room_number)).toEqual(["302"]);

    expect(body.departingToday.length).toBe(1);
    expect(body.departingToday[0].room_number).toBe("303");
    expect(body.departingToday[0].last_name).toBe("Tester");
    expect(body.departuresToday).toBe(1);
  });

  it("counts only checked-in guests as in-house, and shows who is in a turnover room", async () => {
    const dashboard = async () =>
      JSON.parse(
        (
          await app.inject({
            method: "GET",
            url: `/dashboard?today=${theDay}`,
            headers: auth,
          })
        ).body,
      );

    // Two rooms are booked for tonight, but nobody has checked in yet.
    const before = await dashboard();
    expect(before.roomStatus.occupied).toBe(2);
    expect(before.roomStatus.inHouse).toBe(0);

    // 303's departing guest is checked in, and a new guest arrives there today.
    const leaving = before.departingToday[0];
    const checkIn = await app.inject({
      method: "PATCH",
      url: `/reservation-rooms/${leaving.reservation_room_id}/status`,
      headers: auth,
      payload: { status: "checked_in" },
    });
    expect(checkIn.statusCode).toBe(200);
    const next = await app.inject({
      method: "POST",
      url: "/guests",
      headers: auth,
      payload: { firstName: "Next", lastName: "Arrival" },
    });
    const booked = await app.inject({
      method: "POST",
      url: "/reservations",
      headers: auth,
      payload: {
        guestId: JSON.parse(next.body).id,
        rooms: [
          { roomId: rooms["303"], rateCents: 10000, checkIn: theDay, checkOut: tomorrow },
        ],
      },
    });
    expect(booked.statusCode).toBe(201);

    const after = await dashboard();
    expect(after.roomStatus.occupied).toBe(3);
    expect(after.roomStatus.inHouse).toBe(1);
    const room = after.roomBoard.find(
      (r: { room_number: string }) => r.room_number === "303",
    );
    expect(room.guest_last_name).toBe("Arrival");
    expect(room.occupant_last_name).toBe("Tester");
    expect(room.occupant_check_out).toBe(theDay);
    // The board acts on both stays, so it needs to tell them apart.
    expect(room.occupant_reservation_room_id).toBe(leaving.reservation_room_id);
    expect(room.occupant_reservation_id).toBe(leaving.reservation_id);
    expect(room.reservation_id).toBe(JSON.parse(booked.body).id);
    expect(room.reservation_room_id).not.toBe(leaving.reservation_room_id);
    expect(room.room_status).toBe("available");
    expect(room.next_check_in).toBeNull();
  });
});
