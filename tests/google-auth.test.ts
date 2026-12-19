import { describe, it, expect, beforeAll } from "vitest";
import { buildApp } from "../apps/api/src/index.js";
import type { FastifyInstance } from "fastify";

// The Google routes verify the ID token against Google, so these only assert the
// routes are registered and fail closed on a bogus credential / bad payload — no
// live Google round-trip with a valid token.
describe("google sign-in routes", () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = buildApp();
    await app.ready();
  });

  it("rejects an invalid google credential on login", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/google/login",
      payload: { credential: "not-a-real-token" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("validates the signup payload (hotelName required)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/google/signup",
      payload: { credential: "some-token" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects an invalid google credential on signup", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/google/signup",
      payload: { credential: "not-a-real-token", hotelName: "Test Hotel" },
    });
    // 401 (bad token) in the normal case; 403 only if signups happen to be closed.
    expect([401, 403]).toContain(res.statusCode);
  });
});
