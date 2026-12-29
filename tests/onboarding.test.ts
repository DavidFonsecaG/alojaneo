import { describe, it, expect, beforeAll } from "vitest";
import { buildApp } from "../apps/api/src/index.js";
import { withTenant } from "../apps/api/src/db.js";
import { getLastDevCode } from "../apps/api/src/mail/index.js";
import { signupHotel } from "./helpers.js";
import type { FastifyInstance } from "fastify";

// 1×1 transparent PNG
const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const ALL = [
  "booking_page",
  "room_types",
  "rooms",
  "rates",
  "team",
  "test_reservation",
];

let unique = 0;
const email = (name: string) => `${name}-${Date.now()}-${unique++}@test.com`;

describe("onboarding checklist", () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });

  type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  async function call(token: string, method: Method, url: string, payload?: object) {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      ...(payload ? { payload } : {}),
    });
    return { code: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
  }
  const get = async (token: string) => {
    const res = await call(token, "GET", "/onboarding");
    expect(res.code).toBe(200);
    return res.body;
  };
  const statuses = (view: any): Record<string, string> =>
    Object.fromEntries(view.steps.map((s: any) => [s.id, s.status]));

  const newHotel = (name: string) =>
    signupHotel(app, { hotelName: name, email: email("owner"), password: "password123" });

  async function addStaff(admin: string, permissions: object): Promise<string> {
    const address = email("staff");
    const created = await call(admin, "POST", "/users", {
      email: address,
      password: "password123",
      role: "general",
      permissions,
    });
    expect(created.code).toBe(201);
    await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: address, password: "password123" },
    });
    const res = await app.inject({
      method: "POST",
      url: "/auth/verify-code",
      payload: { email: address, code: getLastDevCode(address) },
    });
    return JSON.parse(res.body).token;
  }

  it("needs a session", async () => {
    const res = await app.inject({ method: "GET", url: "/onboarding" });
    expect(res.statusCode).toBe(401);
  });

  it("completes each step only once its data exists, then finishes for good", async () => {
    const { token } = await newHotel("Steps Hotel");

    const start = await get(token);
    expect(start.status).toBe("active");
    expect(start.canManage).toBe(true);
    expect(start.steps.map((s: any) => s.id)).toEqual(ALL);
    expect(start.steps.every((s: any) => s.status === "todo")).toBe(true);
    expect(start.progress).toEqual({ completed: 0, total: 6, minutesLeft: 20 });

    // Runs one change and checks that exactly these steps became done.
    let done: string[] = [];
    const after = async (added: string[]) => {
      done = [...done, ...added];
      const view = await get(token);
      const now = statuses(view);
      for (const id of ALL) {
        expect(`${id}: ${now[id]}`).toBe(`${id}: ${done.includes(id) ? "done" : "todo"}`);
      }
      expect(view.progress.completed).toBe(done.length);
      return view;
    };

    // 1. Booking page: the name from signup isn't enough, it needs a photo.
    await call(token, "PATCH", "/hotel/profile", { accentColor: "#0c4a6e" });
    await after([]);
    const banner = await call(token, "PATCH", "/hotel/profile", { bannerUrl: PNG });
    expect(banner.code).toBe(200);
    await after(["booking_page"]);

    // 2. Room types
    const type = await call(token, "POST", "/room-types", {
      name: "Standard",
      maxOccupancy: 2,
    });
    await after(["room_types"]);

    // 3. Rooms
    const room = await call(token, "POST", "/rooms", {
      roomTypeId: type.body.id,
      roomNumber: "101",
    });
    await after(["rooms"]);

    // 4. Rates: every room type needs one, not just the first.
    const suite = await call(token, "POST", "/room-types", {
      name: "Suite",
      maxOccupancy: 4,
    });
    const rate = (roomTypeId: string) =>
      call(token, "POST", "/rate-plans", {
        roomTypeId,
        name: "Flexible",
        baseRateCents: 8000,
      });
    await rate(type.body.id);
    await after([]);
    await rate(suite.body.id);
    await after(["rates"]);

    // 5. Team: done with a second person
    await addStaff(token, {});
    await after(["team"]);

    // 6. A reservation
    const guest = await call(token, "POST", "/guests", {
      firstName: "Ana",
      lastName: "Prueba",
    });
    const booking = await call(token, "POST", "/reservations", {
      guestId: guest.body.id,
      rooms: [
        {
          roomId: room.body.id,
          rateCents: 8000,
          checkIn: "2031-03-01",
          checkOut: "2031-03-02",
        },
      ],
    });
    expect(booking.code).toBe(201);
    const end = await after(["test_reservation"]);
    expect(end.status).toBe("finished");
    expect(end.progress).toEqual({ completed: 6, total: 6, minutesLeft: 0 });

    // A later room type without a price shows as pending, but doesn't bring
    // the checklist back.
    await call(token, "POST", "/room-types", { name: "Cabin", maxOccupancy: 2 });
    const later = await get(token);
    expect(statuses(later).rates).toBe("todo");
    expect(later.status).toBe("finished");
  });

  it("skips and unskips only the optional step", async () => {
    const { token } = await newHotel("Skip Hotel");
    const skip = (id: string, skipped: unknown) =>
      call(token, "PUT", `/onboarding/steps/${id}/skip`, { skipped } as object);

    const on = await skip("team", true);
    expect(on.code).toBe(200);
    expect(statuses(on.body).team).toBe("skipped");
    expect(on.body.progress).toEqual({ completed: 1, total: 6, minutesLeft: 18 });
    await skip("team", true); // skipping twice is harmless
    expect(statuses(await get(token)).team).toBe("skipped");

    const off = await skip("team", false);
    expect(statuses(off.body).team).toBe("todo");
    expect(off.body.progress.completed).toBe(0);

    expect((await skip("rooms", true)).code).toBe(400);
    expect((await skip("nope", true)).code).toBe(404);
    expect((await skip("team", "yes")).code).toBe(400);

    // Real data wins over a skip.
    await skip("team", true);
    await addStaff(token, {});
    expect(statuses(await get(token)).team).toBe("done");
  });

  it("dismisses and restores the checklist without losing skips", async () => {
    const { token } = await newHotel("Dismiss Hotel");
    await call(token, "PUT", "/onboarding/steps/team/skip", { skipped: true });

    const off = await call(token, "PUT", "/onboarding/dismissed", { dismissed: true });
    expect(off.code).toBe(200);
    expect(off.body.status).toBe("dismissed");
    expect((await get(token)).status).toBe("dismissed");

    const on = await call(token, "PUT", "/onboarding/dismissed", { dismissed: false });
    expect(on.body.status).toBe("active");
    expect(statuses(on.body).team).toBe("skipped");
  });

  it("shows people only the steps they can do, and lets only admins manage it", async () => {
    const { token } = await newHotel("Roles Hotel");
    const desk = await addStaff(token, { reservations: { view: true, create: true } });
    const cleaner = await addStaff(token, { housekeeping: { view: true, manage: true } });

    const deskView = await get(desk);
    expect(deskView.steps.map((s: any) => s.id)).toEqual(["test_reservation"]);
    expect(deskView.canManage).toBe(false);
    expect(deskView.progress).toEqual({ completed: 0, total: 1, minutesLeft: 2 });
    expect((await get(cleaner)).steps).toEqual([]);

    for (const [url, body] of [
      ["/onboarding/dismissed", { dismissed: true }],
      ["/onboarding/steps/team/skip", { skipped: true }],
    ] as const) {
      expect((await call(desk, "PUT", url, body)).code).toBe(403);
    }
    // The hotel's choice applies to everyone in it.
    await call(token, "PUT", "/onboarding/dismissed", { dismissed: true });
    expect((await get(desk)).status).toBe("dismissed");
  });

  it("never lets hotel A read or change hotel B's checklist", async () => {
    const a = await newHotel("Onboarding A");
    const b = await newHotel("Onboarding B");

    // B has progress and stored choices; A must not see any of it.
    await call(b.token, "POST", "/room-types", { name: "B type", maxOccupancy: 2 });
    await call(b.token, "PUT", "/onboarding/steps/team/skip", { skipped: true });
    await call(b.token, "PUT", "/onboarding/dismissed", { dismissed: true });
    const viewA = await get(a.token);
    expect(viewA.status).toBe("active");
    expect(viewA.progress.completed).toBe(0);

    // Naming another hotel in the query or body changes nothing there.
    const sneaky = await app.inject({
      method: "PUT",
      url: `/onboarding/dismissed?hotelId=${b.hotel.id}`,
      headers: { authorization: `Bearer ${a.token}` },
      payload: { dismissed: false, hotelId: b.hotel.id, hotel_id: b.hotel.id },
    });
    expect(sneaky.statusCode).toBe(200);
    await call(a.token, "PUT", "/onboarding/steps/team/skip", { skipped: false });
    const viewB = await get(b.token);
    expect(viewB.status).toBe("dismissed");
    expect(statuses(viewB).team).toBe("skipped");

    // The database itself refuses, whatever the API code does.
    await withTenant(a.hotel.id, async (tx) => {
      const rows = await tx`select hotel_id from onboarding_state`;
      expect(rows.map((r) => r.hotel_id)).toEqual([a.hotel.id]);
      const changed = await tx`
        update onboarding_state set dismissed_at = null where hotel_id = ${b.hotel.id}
      `;
      expect(changed.count).toBe(0);
      const deleted = await tx`
        delete from onboarding_state where hotel_id = ${b.hotel.id}
      `;
      expect(deleted.count).toBe(0);
    });
    const c = await newHotel("Onboarding C");
    await expect(
      withTenant(
        a.hotel.id,
        (tx) => tx`insert into onboarding_state (hotel_id) values (${c.hotel.id})`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
