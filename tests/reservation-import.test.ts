import { describe, it, expect, beforeAll } from "vitest";
import { buildApp } from "../apps/api/src/index.js";
import { signupHotel } from "./helpers.js";
import type { FastifyInstance } from "fastify";

// Bulk reservation import (migration off another PMS). One row = one booking (a
// reservation folder), which may hold several rooms. The importer resolves every
// room, matches/creates the guest, and reports per-row outcomes. These tests
// exercise the matching, scarcity, idempotency, multi-room and cancelled-stay
// paths against the real API + DB.
describe("reservation import through the real API", () => {
  let app: FastifyInstance;
  let token: string;

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
    const ts = Date.now();

    const signup = await signupHotel(app, {
      hotelName: "Import Test Hotel",
      email: `import-${ts}@test.com`,
      password: "password123",
    });
    token = signup.token;

    const auth = { authorization: `Bearer ${token}` };

    // Two room types, one room each — so "Standard" has exactly one room and a
    // second overlapping stay has nowhere to go.
    const std = await app.inject({
      method: "POST",
      url: "/room-types",
      headers: auth,
      payload: { name: "Standard", maxOccupancy: 2 },
    });
    const stdId = JSON.parse(std.body).id;
    const suite = await app.inject({
      method: "POST",
      url: "/room-types",
      headers: auth,
      payload: { name: "Suite", maxOccupancy: 3 },
    });
    const suiteId = JSON.parse(suite.body).id;

    await app.inject({
      method: "POST",
      url: "/rooms",
      headers: auth,
      payload: { roomTypeId: stdId, roomNumber: "201" },
    });
    await app.inject({
      method: "POST",
      url: "/rooms",
      headers: auth,
      payload: { roomTypeId: suiteId, roomNumber: "301" },
    });
  });

  it("imports matched rows and reports skips/errors per row", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/reservations/import",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        channel: "little_hotelier",
        rows: [
          // 0: matched by room type → imported, takes the one Standard room
          {
            externalId: "LH1",
            guest: { firstName: "Ana", lastName: "Rivas", email: "ana@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "confirmed",
            rooms: [{ roomTypeName: "Standard", rateCents: 10000 }],
          },
          // 1: matched by explicit room number → imported, checked-out stay
          {
            externalId: "LH2",
            guest: { firstName: "Jose", lastName: "Cheve", email: "jose@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "checked_out",
            rooms: [{ roomNumber: "301", rateCents: 20000 }],
          },
          // 2: another Standard for the same dates → no free room → skipped
          {
            externalId: "LH3",
            guest: { firstName: "Mia", lastName: "Lopez", email: "mia@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "confirmed",
            rooms: [{ roomTypeName: "Standard", rateCents: 10000 }],
          },
          // 3: duplicate externalId of row 0 → skipped (idempotent)
          {
            externalId: "LH1",
            guest: { firstName: "Ana", lastName: "Rivas", email: "ana@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "confirmed",
            rooms: [{ roomTypeName: "Standard", rateCents: 10000 }],
          },
          // 4: unknown room type → error
          {
            externalId: "LH5",
            guest: { firstName: "Sam", lastName: "Vega", email: "sam@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "confirmed",
            rooms: [{ roomTypeName: "Penthouse", rateCents: 10000 }],
          },
          // 5: cancelled Standard for the same dates → imported (holds nothing)
          {
            externalId: "LH6",
            guest: { firstName: "Leo", lastName: "Paz", email: "leo@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "cancelled",
            rooms: [{ roomTypeName: "Standard", rateCents: 10000 }],
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.imported).toBe(3); // LH1, LH2, LH6
    expect(body.skipped).toBe(2); // LH3 (no room), LH1 (dup)
    expect(body.errors).toBe(1); // LH5 (unknown type)

    expect(body.results[0].status).toBe("imported");
    expect(body.results[0].bookingRef).toMatch(/^BK-\d+$/);
    expect(body.results[2].status).toBe("skipped");
    expect(body.results[3].status).toBe("skipped");
    expect(body.results[3].reason).toBe("Already imported");
    expect(body.results[4].status).toBe("error");
  });

  it("imports a multi-room booking as one reservation with several rooms", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/reservations/import",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        channel: "little_hotelier",
        rows: [
          // One booking, two rooms, on dates clear of the first batch.
          {
            externalId: "LH-MULTI",
            guest: {
              firstName: "Grupo",
              lastName: "Familiar",
              email: "grupo@x.com",
            },
            checkIn: "2027-04-01",
            checkOut: "2027-04-03",
            status: "confirmed",
            rooms: [
              { roomNumber: "201", rateCents: 10000 },
              { roomNumber: "301", rateCents: 20000 },
            ],
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.imported).toBe(1);

    // Find it and confirm it is one folder holding both rooms, total = sum.
    const list = await app.inject({
      method: "GET",
      url: "/reservations",
      headers: { authorization: `Bearer ${token}` },
    });
    const multi = JSON.parse(list.body).find(
      (r: { room_count: number; total_amount_cents: number }) =>
        r.room_count === 2,
    );
    expect(multi).toBeDefined();
    expect(multi.total_amount_cents).toBe(30000);

    const detail = await app.inject({
      method: "GET",
      url: `/reservations/${multi.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const d = JSON.parse(detail.body);
    expect(d.external_reservation_id).toBe("LH-MULTI");
    expect(d.rooms.length).toBe(2);
    expect(d.rooms.map((r: { room_number: string }) => r.room_number).sort()).toEqual([
      "201",
      "301",
    ]);
  });

  it("rejects a multi-room booking atomically if any room can't be placed", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/reservations/import",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        channel: "little_hotelier",
        rows: [
          // Room 201 is free on these dates, but "999" doesn't exist → the
          // whole booking must error and leave nothing behind.
          {
            externalId: "LH-ATOMIC",
            guest: { firstName: "Half", lastName: "Booking", email: "half@x.com" },
            checkIn: "2027-05-01",
            checkOut: "2027-05-03",
            status: "confirmed",
            rooms: [
              { roomNumber: "201", rateCents: 10000 },
              { roomNumber: "999", rateCents: 10000 },
            ],
          },
        ],
      },
    });
    const body = JSON.parse(res.body);
    expect(body.errors).toBe(1);
    expect(body.results[0].status).toBe("error");

    // Nothing persisted: 201 is still bookable on those dates, so a clean
    // single-room booking now succeeds.
    const retry = await app.inject({
      method: "POST",
      url: "/reservations/import",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        rows: [
          {
            externalId: "LH-ATOMIC-OK",
            guest: { firstName: "Whole", lastName: "Booking", email: "whole@x.com" },
            checkIn: "2027-05-01",
            checkOut: "2027-05-03",
            status: "confirmed",
            rooms: [{ roomNumber: "201", rateCents: 10000 }],
          },
        ],
      },
    });
    expect(JSON.parse(retry.body).imported).toBe(1);
  });

  it("surfaces the imported reservations with their channel and status", async () => {
    const list = await app.inject({
      method: "GET",
      url: "/reservations",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.statusCode).toBe(200);
    const rows = JSON.parse(list.body);

    const checkedOut = rows.find(
      (r: { status: string }) => r.status === "checked_out",
    );
    expect(checkedOut).toBeDefined();

    const detail = await app.inject({
      method: "GET",
      url: `/reservations/${checkedOut.id}`,
      headers: { authorization: `Bearer ${token}` },
    });
    const d = JSON.parse(detail.body);
    expect(d.channel).toBe("little_hotelier");
    expect(d.source).toBe("import");
    expect(d.external_reservation_id).toBe("LH2");
    expect(d.rooms[0].status).toBe("checked_out");
  });

  it("is idempotent — re-importing the same rows skips them all", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/reservations/import",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        channel: "little_hotelier",
        rows: [
          {
            externalId: "LH1",
            guest: { firstName: "Ana", lastName: "Rivas", email: "ana@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "confirmed",
            rooms: [{ roomTypeName: "Standard", rateCents: 10000 }],
          },
          {
            externalId: "LH2",
            guest: { firstName: "Jose", lastName: "Cheve", email: "jose@x.com" },
            checkIn: "2027-03-01",
            checkOut: "2027-03-03",
            status: "checked_out",
            rooms: [{ roomNumber: "301", rateCents: 20000 }],
          },
        ],
      },
    });
    const body = JSON.parse(res.body);
    expect(body.imported).toBe(0);
    expect(body.skipped).toBe(2);
  });
});
