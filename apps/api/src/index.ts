import "./env.js"; // load .env before anything reads process.env
import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import { ZodError } from "zod";
import { authRoutes } from "./routes/auth.js";
import { roomTypeRoutes } from "./routes/roomTypes.js";
import { roomRoutes } from "./routes/rooms.js";
import { ratePlanRoutes } from "./routes/ratePlans.js";
import { guestRoutes } from "./routes/guests.js";
import { reservationRoutes } from "./routes/reservations.js";
import { paymentRoutes } from "./routes/payments.js";
import { housekeepingRoutes } from "./routes/housekeeping.js";
import { hotelSettingsRoutes } from "./routes/hotelSettings.js";
import { hotelPaymentRoutes } from "./routes/hotelPayments.js";
import { userRoutes } from "./routes/users.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { meRoutes } from "./routes/me.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { publicBookingRoutes } from "./routes/publicBooking.js";
import { webhookRoutes } from "./routes/webhooks.js";
import { platformRoutes } from "./routes/platform.js";
import { internalRoutes } from "./routes/internal.js";

export function buildApp() {
  const app = Fastify({
    // Structured request logging in real runs (captured by the host), off under
    // tests to keep output clean. Redact bearer tokens so they never hit logs.
    logger:
      process.env.NODE_ENV === "test"
        ? false
        : {
            level: process.env.LOG_LEVEL ?? "info",
            redact: ["req.headers.authorization"],
          },
  });

  // Security headers. The API serves JSON, so no HTML CSP is needed; helmet
  // still sets HSTS, X-Content-Type-Options, frameguard, Referrer-Policy, etc.
  app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });

  // Baseline per-IP rate limiting against brute-force/abuse. Sensitive auth +
  // booking routes set tighter per-route limits via `config.rateLimit`. Off
  // under tests (app.inject fires many requests rapidly).
  if (process.env.NODE_ENV !== "test") {
    app.register(rateLimit, {
      global: true,
      max: 200,
      timeWindow: "1 minute",
    });
  }

  // CORS. In production set CORS_ORIGINS to a comma-separated allowlist of the
  // front-end origins (e.g. https://app.alojaneo.com,https://book.alojaneo.com,
  // https://admin.alojaneo.com). The embedded booking engine runs inside an
  // iframe served from book.alojaneo.com, so its API calls carry that origin —
  // the allowlist covers embeds too, no per-hotel-domain entries needed.
  // Unset (local dev, where the Vite proxy makes calls same-origin) → reflect
  // any origin. Server-to-server callers like gateway webhooks send no Origin
  // and are unaffected.
  const corsOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  // In production, never reflect an arbitrary Origin: if CORS_ORIGINS is unset,
  // deny cross-origin browser requests (same-origin and no-Origin callers like
  // webhooks are unaffected). Dev reflects any origin for convenience.
  const corsOrigin =
    corsOrigins.length > 0
      ? corsOrigins
      : process.env.NODE_ENV === "production"
        ? false
        : true;
  app.register(cors, {
    origin: corsOrigin,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 86_400,
  });

  // Zod validation failures are client errors, not 500s. (Errors that already
  // carry a statusCode — e.g. our 409 conflicts — pass through unchanged.)
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "Validation failed",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    // Log unexpected 500s (stack to the server console); keep the client
    // response generic so internals aren't leaked.
    if (status >= 500) {
      // eslint-disable-next-line no-console
      console.error("[api] 500:", (err as Error).stack ?? err);
    }
    const message =
      status >= 500 ? "Server error" : ((err as Error).message ?? "Error");
    return reply.code(status).send({ error: message });
  });

  app.get("/health", async () => ({ ok: true }));

  // Public routes (no auth)
  app.register(authRoutes);
  app.register(publicBookingRoutes);
  app.register(webhookRoutes);
  app.register(platformRoutes);
  app.register(internalRoutes); // secret-guarded scheduled maintenance

  // Authenticated routes
  app.register(roomTypeRoutes);
  app.register(roomRoutes);
  app.register(ratePlanRoutes);
  app.register(guestRoutes);
  app.register(reservationRoutes);
  app.register(paymentRoutes);
  app.register(housekeepingRoutes);
  app.register(hotelSettingsRoutes);
  app.register(hotelPaymentRoutes);
  app.register(userRoutes);
  app.register(dashboardRoutes);
  app.register(meRoutes);
  app.register(onboardingRoutes);

  return app;
}

if (process.env.NODE_ENV !== "test") {
  // A stray rejected promise (e.g. a fire-and-forget email send) must not take
  // the whole API down — log it and keep serving. A truly uncaught exception
  // leaves the process in an unknown state, so log and exit for a clean restart.
  process.on("unhandledRejection", (reason) => {
    // eslint-disable-next-line no-console
    console.error("[api] unhandledRejection:", reason);
  });
  process.on("uncaughtException", (err) => {
    // eslint-disable-next-line no-console
    console.error("[api] uncaughtException:", err);
    process.exit(1);
  });

  const app = buildApp();
  // Hosts (Render, Fly, Railway, …) inject PORT and expect the app to bind it
  // on 0.0.0.0; fall back to 3001 for local dev.
  const port = Number(process.env.PORT ?? 3001);
  app.listen({ port, host: "0.0.0.0" }).then(() => {
    console.log(`API listening on :${port}`);
  });
}
