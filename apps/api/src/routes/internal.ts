import type { FastifyInstance } from "fastify";
import { timingSafeEqual } from "node:crypto";
import { sqlUnscoped } from "../db.js";
import { reconcileHotelPayments } from "../payments/reconcile.js";

// Constant-time string compare (avoids leaking the secret via timing). Returns
// false on any length mismatch without branching on content.
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// Scheduled-maintenance endpoints, guarded by a shared secret (CRON_SECRET)
// rather than a user JWT — meant to be hit by an external scheduler (a free
// cron-job.org ping, a Render cron job, or a GitHub Action). Operates across
// hotels via sqlUnscoped (hotels has no RLS); the per-hotel reconcile sets its
// own tenant context.
export async function internalRoutes(app: FastifyInstance) {
  app.post("/internal/reconcile", async (req, reply) => {
    const secret = process.env.CRON_SECRET;
    // Disabled until a secret is configured, so the endpoint is never open.
    if (!secret) {
      return reply
        .code(503)
        .send({ error: "Reconcile disabled (CRON_SECRET not set)." });
    }
    const provided = req.headers["x-cron-secret"];
    if (typeof provided !== "string" || !safeEqual(provided, secret)) {
      return reply.code(401).send({ error: "Unauthorized" });
    }

    // Only hotels with a live gateway can have stuck 'pending' charges.
    const hotels = await sqlUnscoped`
      select id from hotels where payment_enabled = true
    `;
    let checked = 0;
    let settled = 0;
    for (const h of hotels) {
      try {
        const r = await reconcileHotelPayments(h.id as string);
        checked += r.checked;
        settled += r.settled;
      } catch (err) {
        // One hotel's failure shouldn't abort the whole sweep.
        // eslint-disable-next-line no-console
        console.error(
          `[reconcile] hotel ${h.id} failed:`,
          (err as Error).message,
        );
      }
    }
    return { hotels: hotels.length, checked, settled };
  });
}
