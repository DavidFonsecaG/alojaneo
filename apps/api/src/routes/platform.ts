import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { sqlUnscoped, withTenant } from "../db.js";
import {
  hashPassword,
  signPlatformToken,
  verifyPassword,
} from "../lib/auth.js";
import {
  consumeLoginCode,
  issueLoginCode,
  issueResetCode,
} from "../lib/loginCode.js";
import { requirePlatformOwner } from "../middleware/requirePlatformOwner.js";
import { recordAudit } from "../lib/audit.js";
import { defaultAdminPermissions } from "./auth.js";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
const verifyCodeSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "code must be 6 digits"),
});
const slugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9-]+$/, "slug must be lowercase letters, numbers, hyphens");
const createHotelSchema = z.object({
  name: z.string().min(1),
  slug: slugSchema,
  adminEmail: z.string().email(),
  adminPassword: z.string().min(8),
});

const updateHotelSchema = z
  .object({
    name: z.string().min(1).optional(),
    slug: slugSchema.optional(),
    currency: z.string().min(1).max(8).optional(),
    depositPolicyType: z.enum(["full", "percentage", "none"]).optional(),
    depositPercentage: z.number().int().min(0).max(100).nullable().optional(),
    status: z.enum(["active", "suspended"]).optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

const addUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["admin", "general"]).default("admin"),
});

const updateSettingsSchema = z
  .object({
    signupsOpen: z.boolean().optional(),
    defaultCurrency: z.string().min(1).max(8).optional(),
    announcement: z.string().max(500).nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

// Cross-hotel console for the platform owner (the developer running the SaaS).
// Its own OTP login issues a platform token (no hotel/role), and the /platform
// data routes are gated to the owner.
export async function platformRoutes(app: FastifyInstance) {
  // ── Owner login (public, same OTP flow, owner-only) ────────────────
  app.post("/platform/auth/login", { config: { rateLimit: { max: 15, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { email, password } = loginSchema.parse(req.body);
    const [user] = await sqlUnscoped`
      select id, email, password_hash, is_platform_owner
      from users where email = ${email}
    `;
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }
    if (!user.is_platform_owner) {
      return reply.code(403).send({ error: "Not a platform owner" });
    }
    await issueLoginCode(user.id, user.email);
    return reply.send({ challenge: "code", email: user.email });
  });

  app.post("/platform/auth/verify-code", { config: { rateLimit: { max: 15, timeWindow: "1 minute" } } }, async (req, reply) => {
    const { email, code } = verifyCodeSchema.parse(req.body);
    const [user] = await sqlUnscoped`
      select id, is_platform_owner from users where email = ${email}
    `;
    if (!user || !user.is_platform_owner) {
      return reply.code(401).send({ error: "Invalid or expired code" });
    }
    if (!(await consumeLoginCode(user.id, code))) {
      return reply.code(401).send({ error: "Invalid or expired code" });
    }
    return reply.send({ token: signPlatformToken(user.id) });
  });

  // ── Owner-only data routes ─────────────────────────────────────────
  app.get(
    "/platform/hotels",
    { preHandler: requirePlatformOwner },
    async () =>
      sqlUnscoped`
        select id, name, slug, currency, deposit_policy_type,
               deposit_percentage, status, banner_url is not null as has_banner,
               booking_seq, created_at
        from hotels
        order by created_at desc
      `,
  );

  app.get<{ Params: { id: string } }>(
    "/platform/hotels/:id",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const { id } = req.params;
      const [hotel] = await sqlUnscoped`
        select id, name, slug, currency, deposit_policy_type,
               deposit_percentage, status, booking_seq, created_at
        from hotels where id = ${id}
      `;
      if (!hotel) return reply.code(404).send({ error: "Hotel not found" });

      // Drill into the hotel's own (RLS-protected) data by setting its context.
      const { users, counts } = await withTenant(id, async (tx) => {
        const users = await tx`
          select hu.id, hu.role, u.email, hu.created_at
          from hotel_users hu join users u on u.id = hu.user_id
          order by hu.created_at
        `;
        const [counts] = await tx`
          select
            (select count(*)::int from rooms) as rooms,
            (select count(*)::int from reservations) as reservations,
            (select count(*)::int from guests) as guests
        `;
        return { users, counts };
      });

      return { ...hotel, users, counts };
    },
  );

  app.post(
    "/platform/hotels",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const body = createHotelSchema.parse(req.body);
      const passwordHash = await hashPassword(body.adminPassword);
      const [ps] = await sqlUnscoped`
        select default_currency from platform_settings where id = 1
      `;
      const currency = (ps?.default_currency as string) ?? "USD";
      try {
        const hotel = await sqlUnscoped.begin(async (tx) => {
          const [hotel] = await tx`
            insert into hotels (name, slug, currency)
            values (${body.name}, ${body.slug}, ${currency})
            returning id, name, slug, currency, created_at
          `;
          await tx`select set_config('app.current_hotel_id', ${hotel.id}, true)`;
          const [user] = await tx`
            insert into users (email, password_hash)
            values (${body.adminEmail}, ${passwordHash})
            returning id
          `;
          await tx`
            insert into hotel_users (hotel_id, user_id, role, permissions)
            values (${hotel.id}, ${user.id}, 'admin', ${tx.json(defaultAdminPermissions)})
          `;
          return hotel;
        });
        await recordAudit({
          action: "hotel.created",
          actorType: "platform_owner",
          actorId: req.platformUserId,
          targetType: "hotel",
          targetId: hotel.id,
          targetLabel: hotel.name,
        });
        return reply.code(201).send(hotel);
      } catch (err) {
        // slug or email already taken
        if ((err as { code?: string })?.code === "23505") {
          return reply
            .code(409)
            .send({ error: "That slug or admin email is already in use." });
        }
        throw err;
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/platform/hotels/:id",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const [deleted] = await sqlUnscoped`
        delete from hotels where id = ${req.params.id} returning id, name
      `;
      if (!deleted) return reply.code(404).send({ error: "Hotel not found" });
      await recordAudit({
        action: "hotel.deleted",
        actorType: "platform_owner",
        actorId: req.platformUserId,
        targetType: "hotel",
        targetId: deleted.id,
        targetLabel: deleted.name,
      });
      return reply.code(204).send();
    },
  );

  // Edit a hotel's config (name, slug, currency, deposit policy) and its
  // active/suspended status.
  app.patch<{ Params: { id: string } }>(
    "/platform/hotels/:id",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const body = updateHotelSchema.parse(req.body);
      try {
        const [hotel] = await sqlUnscoped`
          update hotels set
            name = coalesce(${body.name ?? null}, name),
            slug = coalesce(${body.slug ?? null}, slug),
            currency = coalesce(${body.currency ?? null}, currency),
            deposit_policy_type = coalesce(${body.depositPolicyType ?? null}, deposit_policy_type),
            deposit_percentage = ${
              body.depositPercentage === undefined
                ? sqlUnscoped`deposit_percentage`
                : body.depositPercentage
            },
            status = coalesce(${body.status ?? null}, status)
          where id = ${req.params.id}
          returning id, name, slug, currency, deposit_policy_type,
                    deposit_percentage, status, booking_seq, created_at
        `;
        if (!hotel) return reply.code(404).send({ error: "Hotel not found" });
        const action =
          body.status === "suspended"
            ? "hotel.suspended"
            : body.status === "active"
              ? "hotel.reactivated"
              : "hotel.updated";
        await recordAudit({
          action,
          actorType: "platform_owner",
          actorId: req.platformUserId,
          targetType: "hotel",
          targetId: hotel.id,
          targetLabel: hotel.name,
        });
        return hotel;
      } catch (err) {
        if ((err as { code?: string })?.code === "23505") {
          return reply.code(409).send({ error: "That slug is already in use." });
        }
        throw err;
      }
    },
  );

  // Add a user (admin by default) to a hotel. Fails if the email already exists.
  app.post<{ Params: { id: string } }>(
    "/platform/hotels/:id/users",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const body = addUserSchema.parse(req.body);
      const [hotel] = await sqlUnscoped`
        select id from hotels where id = ${req.params.id}
      `;
      if (!hotel) return reply.code(404).send({ error: "Hotel not found" });

      const passwordHash = await hashPassword(body.password);
      const perms = body.role === "admin" ? defaultAdminPermissions : {};
      try {
        const member = await sqlUnscoped.begin(async (tx) => {
          await tx`select set_config('app.current_hotel_id', ${hotel.id}, true)`;
          const [user] = await tx`
            insert into users (email, password_hash)
            values (${body.email}, ${passwordHash})
            returning id, email
          `;
          const [hu] = await tx`
            insert into hotel_users (hotel_id, user_id, role, permissions)
            values (${hotel.id}, ${user.id}, ${body.role}, ${tx.json(perms)})
            returning id, role, created_at
          `;
          return {
            id: hu.id,
            role: hu.role,
            email: user.email,
            created_at: hu.created_at,
          };
        });
        await recordAudit({
          action: "user.added",
          actorType: "platform_owner",
          actorId: req.platformUserId,
          targetType: "user",
          targetId: req.params.id,
          targetLabel: body.email,
          metadata: { role: body.role },
        });
        return reply.code(201).send(member);
      } catch (err) {
        if ((err as { code?: string })?.code === "23505") {
          return reply
            .code(409)
            .send({ error: "That email is already registered." });
        }
        throw err;
      }
    },
  );

  // Email a password-reset code to one of a hotel's users (they finish via the
  // normal /auth/reset-password flow).
  app.post<{ Params: { id: string; userId: string } }>(
    "/platform/hotels/:id/users/:userId/reset-password",
    { preHandler: requirePlatformOwner },
    async (req, reply) => {
      const { id, userId } = req.params;
      const member = await withTenant(id, async (tx) => {
        const [m] = await tx`
          select u.id, u.email
          from hotel_users hu join users u on u.id = hu.user_id
          where hu.user_id = ${userId}
        `;
        return m;
      });
      if (!member) {
        return reply.code(404).send({ error: "User not found in this hotel" });
      }
      await issueResetCode(member.id as string, member.email as string);
      await recordAudit({
        action: "user.reset_password",
        actorType: "platform_owner",
        actorId: req.platformUserId,
        targetType: "user",
        targetId: member.id as string,
        targetLabel: member.email as string,
      });
      return reply.send({ ok: true, email: member.email });
    },
  );

  // ── Platform-wide settings ─────────────────────────────────────────
  app.get(
    "/platform/settings",
    { preHandler: requirePlatformOwner },
    async () => {
      const [s] = await sqlUnscoped`
        select signups_open, default_currency, announcement, updated_at
        from platform_settings where id = 1
      `;
      return (
        s ?? {
          signups_open: true,
          default_currency: "USD",
          announcement: null,
          updated_at: null,
        }
      );
    },
  );

  app.patch(
    "/platform/settings",
    { preHandler: requirePlatformOwner },
    async (req) => {
      const body = updateSettingsSchema.parse(req.body);
      const [s] = await sqlUnscoped`
        update platform_settings set
          signups_open = coalesce(${body.signupsOpen ?? null}, signups_open),
          default_currency = coalesce(${body.defaultCurrency ?? null}, default_currency),
          announcement = ${
            body.announcement === undefined
              ? sqlUnscoped`announcement`
              : body.announcement
          },
          updated_at = now()
        where id = 1
        returning signups_open, default_currency, announcement, updated_at
      `;
      return s;
    },
  );

  // ── Activity / audit log ────────────────────────────────────────────
  app.get<{ Querystring: { limit?: string; before?: string } }>(
    "/platform/audit",
    { preHandler: requirePlatformOwner },
    async (req) => {
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
      const before = req.query.before;
      try {
        const rows = before
          ? await sqlUnscoped`
              select id, actor_type, actor_email, action, target_type,
                     target_id, target_label, metadata, created_at
              from audit_events
              where created_at < ${before}
              order by created_at desc
              limit ${limit}
            `
          : await sqlUnscoped`
              select id, actor_type, actor_email, action, target_type,
                     target_id, target_label, metadata, created_at
              from audit_events
              order by created_at desc
              limit ${limit}
            `;
        return rows;
      } catch {
        // Table not yet migrated → empty log rather than a 500.
        return [];
      }
    },
  );
}
