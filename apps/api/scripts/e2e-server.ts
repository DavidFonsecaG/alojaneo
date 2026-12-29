// The API for the browser tests (apps/web/e2e): the real app on a local test
// database, plus one route the tests need to read the emailed sign-up code.
// That route exists only here, never in the API that gets deployed.
process.env.NODE_ENV = "test";
process.env.PGHOST = "localhost";
process.env.PGDATABASE = process.env.E2E_DATABASE ?? "hotel_test";
process.env.RESEND_API_KEY = ""; // never send real email

const { buildApp } = await import("../src/index.js");
const { getLastDevCode } = await import("../src/mail/index.js");

const app = buildApp();
app.get<{ Querystring: { email: string } }>("/e2e/code", async (req) => ({
  code: getLastDevCode(req.query.email) ?? null,
}));

const port = Number(process.env.E2E_API_PORT ?? 3101);
await app.listen({ port, host: "127.0.0.1" });
console.log(`E2E API on :${port}, database ${process.env.PGDATABASE}`);
