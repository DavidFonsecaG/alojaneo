import type { FastifyInstance } from "fastify";
import { sqlUnscoped } from "../db.js";
import { reconcileHotelPayments } from "../payments/reconcile.js";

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
    if (req.headers["x-cron-secret"] !== secret) {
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
