import { describe, it, expect, beforeAll } from "vitest";
import { buildApp } from "../apps/api/src/index.js";
import { getLastDevCode } from "../apps/api/src/mail/index.js";
import { sqlUnscoped } from "../apps/api/src/db.js";
import { signupHotel } from "./helpers.js";
import type { FastifyInstance } from "fastify";

// Covers the owner-only platform console: OTP login that issues a platform
// token, the is_platform_owner gate, and hotel list/detail/create/delete.
describe("platform owner console", () => {
  let app: FastifyInstance;
  let platformToken: string;
  let hotelAdminToken: string; // a normal (non-owner) admin
  let ownerHotelId: string;

  const ts = Date.now();
  const ownerEmail = `owner-${ts}@test.com`;
  const ownerPassword = "ownerpass1";
  const plat = () => ({ authorization: `Bearer ${platformToken}` });

  beforeAll(async () => {
    app = buildApp();
    await app.ready();

    // The owner is a signed-up user flagged as platform owner.
    const ownerSignup = await signupHotel(app, {
      hotelName: "Owner Hotel",
      email: ownerEmail,
      password: ownerPassword,
    });
    ownerHotelId = ownerSignup.hotel.id;
    await sqlUnscoped`update users set is_platform_owner = true where email = ${ownerEmail}`;

    // A separate ordinary hotel admin (not a platform owner).
    hotelAdminToken = (
      await signupHotel(app, {
        hotelName: "Ordinary Hotel",
        email: `ordinary-${ts}@test.com`,
        password: "password123",
      })
    ).token;
  });

  it("rejects a non-owner at the platform login", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/platform/auth/login",
      payload: { email: `ordinary-${ts}@test.com`, password: "password123" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("logs the owner in via the email-code flow", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/platform/auth/login",
      payload: { email: ownerEmail, password: ownerPassword },
    });
    expect(login.statusCode).toBe(200);
    expect(JSON.parse(login.body).challenge).toBe("code");

    const code = getLastDevCode(ownerEmail);
    const verify = await app.inject({
      method: "POST",
      url: "/platform/auth/verify-code",
      payload: { email: ownerEmail, code },
    });
    expect(verify.statusCode).toBe(200);
    platformToken = JSON.parse(verify.body).token;
    expect(platformToken).toBeDefined();
  });

  it("gates /platform routes to the owner token", async () => {
    const noToken = await app.inject({ method: "GET", url: "/platform/hotels" });
    expect(noToken.statusCode).toBe(401);

    const hotelToken = await app.inject({
      method: "GET",
      url: "/platform/hotels",
      headers: { authorization: `Bearer ${hotelAdminToken}` },
    });
    expect(hotelToken.statusCode).toBe(401); // a hotel token is not a platform token
  });

  it("lists all hotels", async () => {
    const res = await app.inject({ method: "GET", url: "/platform/hotels", headers: plat() });
    expect(res.statusCode).toBe(200);
    const hotels = JSON.parse(res.body);
    expect(hotels.some((h: { id: string }) => h.id === ownerHotelId)).toBe(true);
  });

  let createdId: string;

  it("creates a hotel with its first admin", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/platform/hotels",
      headers: plat(),
      payload: {
        name: "Fresh Hotel",
        slug: `fresh-${ts}`,
        adminEmail: `fresh-admin-${ts}@test.com`,
        adminPassword: "freshpass1",
      },
    });
    expect(res.statusCode).toBe(201);
    createdId = JSON.parse(res.body).id;

    // Duplicate slug is rejected.
    const dup = await app.inject({
      method: "POST",
      url: "/platform/hotels",
      headers: plat(),
      payload: {
        name: "Dupe",
        slug: `fresh-${ts}`,
        adminEmail: `dupe-${ts}@test.com`,
        adminPassword: "dupepass1",
      },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("returns hotel detail with counts and its admin", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/platform/hotels/${createdId}`,
      headers: plat(),
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.counts).toEqual({ rooms: 0, reservations: 0, guests: 0 });
    expect(body.users).toHaveLength(1);
    expect(body.users[0].role).toBe("admin");
  });

  it("deletes a hotel", async () => {
    const del = await app.inject({
      method: "DELETE",
      url: `/platform/hotels/${createdId}`,
      headers: plat(),
    });
    expect(del.statusCode).toBe(204);

    const gone = await app.inject({
      method: "GET",
      url: `/platform/hotels/${createdId}`,
      headers: plat(),
    });
    expect(gone.statusCode).toBe(404);
  });

  it("edits a hotel's config", async () => {
    const created = JSON.parse(
      (
        await app.inject({
          method: "POST",
          url: "/platform/hotels",
          headers: plat(),
          payload: {
            name: "Edit Me",
            slug: `edit-${ts}`,
            adminEmail: `edit-admin-${ts}@test.com`,
            adminPassword: "editpass1",
          },
        })
      ).body,
    );

    const res = await app.inject({
      method: "PATCH",
      url: `/platform/hotels/${created.id}`,
      headers: plat(),
      payload: {
        name: "Edited",
        currency: "PEN",
        depositPolicyType: "percentage",
        depositPercentage: 30,
      },
    });
    expect(res.statusCode).toBe(200);
    const b = JSON.parse(res.body);
    expect(b.name).toBe("Edited");
    expect(b.currency).toBe("PEN");
    expect(b.deposit_policy_type).toBe("percentage");
    expect(b.deposit_percentage).toBe(30);
  });

  it("suspends a hotel: blocks staff login and hides the public page", async () => {
    const slug = `susp-${ts}`;
    const adminEmail = `susp-admin-${ts}@test.com`;
    const created = JSON.parse(
      (
        await app.inject({
          method: "POST",
          url: "/platform/hotels",
          headers: plat(),
          payload: {
            name: "Suspendable",
            slug,
            adminEmail,
            adminPassword: "susppass1",
          },
        })
      ).body,
    );

    // Active: login step 1 issues a code.
    const before = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: adminEmail, password: "susppass1" },
    });
    expect(before.statusCode).toBe(200);

    // Suspend.
    const susp = await app.inject({
      method: "PATCH",
      url: `/platform/hotels/${created.id}`,
      headers: plat(),
      payload: { status: "suspended" },
    });
    expect(susp.statusCode).toBe(200);
    expect(JSON.parse(susp.body).status).toBe("suspended");

    // Staff login now blocked; public page hidden.
    const login = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: adminEmail, password: "susppass1" },
    });
    expect(login.statusCode).toBe(403);
    const pub = await app.inject({ method: "GET", url: `/public/${slug}` });
    expect(pub.statusCode).toBe(404);

    // Reactivate restores access.
    await app.inject({
      method: "PATCH",
      url: `/platform/hotels/${created.id}`,
      headers: plat(),
      payload: { status: "active" },
    });
    const relogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: adminEmail, password: "susppass1" },
    });
    expect(relogin.statusCode).toBe(200);
  });

  it("adds a user to a hotel and rejects duplicate emails", async () => {
    const created = JSON.parse(
      (
        await app.inject({
          method: "POST",
          url: "/platform/hotels",
          headers: plat(),
          payload: {
            name: "Team Hotel",
            slug: `team-${ts}`,
            adminEmail: `team-admin-${ts}@test.com`,
            adminPassword: "teampass1",
          },
        })
      ).body,
    );

    const add = await app.inject({
      method: "POST",
      url: `/platform/hotels/${created.id}/users`,
      headers: plat(),
      payload: {
        email: `team-member-${ts}@test.com`,
        password: "memberpass1",
        role: "general",
      },
    });
    expect(add.statusCode).toBe(201);

    const detail = JSON.parse(
      (
        await app.inject({
          method: "GET",
          url: `/platform/hotels/${created.id}`,
          headers: plat(),
        })
      ).body,
    );
    expect(detail.users).toHaveLength(2);

    const dup = await app.inject({
      method: "POST",
      url: `/platform/hotels/${created.id}/users`,
      headers: plat(),
      payload: { email: `team-member-${ts}@test.com`, password: "memberpass1" },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("reads and updates the platform announcement", async () => {
    // Only the inert 'announcement' field is exercised here: signups_open and
    // default_currency are a shared singleton that parallel suites depend on.
    const get = await app.inject({
      method: "GET",
      url: "/platform/settings",
      headers: plat(),
    });
    expect(get.statusCode).toBe(200);
    expect(JSON.parse(get.body)).toHaveProperty("signups_open");

    const msg = `Maintenance window ${ts}`;
    const set = await app.inject({
      method: "PATCH",
      url: "/platform/settings",
      headers: plat(),
      payload: { announcement: msg },
    });
    expect(set.statusCode).toBe(200);
    expect(JSON.parse(set.body).announcement).toBe(msg);

    // Clear it again.
    const clear = await app.inject({
      method: "PATCH",
      url: "/platform/settings",
      headers: plat(),
      payload: { announcement: null },
    });
    expect(JSON.parse(clear.body).announcement).toBeNull();
  });

  it("records platform activity in the audit log", async () => {
    // Earlier tests created, edited and suspended hotels — those events are
    // written (and awaited) before their responses, so they're queryable here.
    const res = await app.inject({
      method: "GET",
      url: "/platform/audit?limit=100",
      headers: plat(),
    });
    expect(res.statusCode).toBe(200);
    const events = JSON.parse(res.body) as { action: string }[];
    expect(Array.isArray(events)).toBe(true);
    const actions = events.map((e) => e.action);
    expect(actions).toContain("hotel.created");
    expect(actions).toContain("hotel.suspended");
  });
});
