import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { withTenant } from "../db.js";
import { findStep, readOnboarding } from "../lib/onboarding.js";
import { requireAuth } from "../middleware/requireAuth.js";

const skipSchema = z.object({ skipped: z.boolean() });
const dismissSchema = z.object({ dismissed: z.boolean() });

// Skipping and hiding change the checklist for the whole hotel.
async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  if (req.role !== "admin") {
    return reply.code(403).send({ error: "Insufficient permissions" });
  }
}

// The setup checklist. The hotel always comes from the session. Every route
// returns the checklist as it now stands for the signed-in user.
export async function onboardingRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/onboarding", async (req) =>
    withTenant(req.hotelId, (tx) => readOnboarding(tx, req)),
  );

  app.put<{ Params: { id: string } }>(
    "/onboarding/steps/:id/skip",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const { skipped } = skipSchema.parse(req.body);
      const step = findStep(req.params.id);
      if (!step) return reply.code(404).send({ error: "Step not found" });
      if (!step.optional) {
        return reply.code(400).send({ error: "This step can't be skipped" });
      }

      return withTenant(req.hotelId, async (tx) => {
        await tx`
          insert into onboarding_state (hotel_id, skipped_steps)
          values (${req.hotelId}, ${skipped ? [step.id] : []}::text[])
          on conflict (hotel_id) do update
            set skipped_steps =
                  array_remove(onboarding_state.skipped_steps, ${step.id})
                  || excluded.skipped_steps,
                updated_at = now()
        `;
        return readOnboarding(tx, req);
      });
    },
  );

  app.put(
    "/onboarding/dismissed",
    { preHandler: requireAdmin },
    async (req) => {
      const { dismissed } = dismissSchema.parse(req.body);
      return withTenant(req.hotelId, async (tx) => {
        await tx`
          insert into onboarding_state (hotel_id, dismissed_at)
          values (${req.hotelId}, case when ${dismissed} then now() end)
          on conflict (hotel_id) do update
            set dismissed_at = excluded.dismissed_at,
                updated_at = now()
        `;
        return readOnboarding(tx, req);
      });
    },
  );
}
