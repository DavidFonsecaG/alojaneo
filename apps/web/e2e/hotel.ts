import { expect, type APIRequestContext } from "@playwright/test";

// Signs up a brand-new hotel through the API and returns its session token.
export async function newHotel(request: APIRequestContext): Promise<string> {
  const email = `e2e-${Date.now()}@test.com`;
  const start = await request.post("/api/auth/signup", {
    data: { hotelName: "Hotel E2E", email, password: "password123" },
  });
  expect(start.ok()).toBe(true);
  const { ticket } = await start.json();
  const { code } = await (
    await request.get("/api/e2e/code", { params: { email } })
  ).json();
  const verify = await request.post("/api/auth/signup/verify", {
    data: { ticket, code },
  });
  expect(verify.status()).toBe(201);
  return (await verify.json()).token;
}
