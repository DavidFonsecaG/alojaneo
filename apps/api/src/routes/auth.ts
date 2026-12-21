import type { FastifyInstance } from "fastify";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { sqlUnscoped, withUserContext } from "../db.js";
import {
  hashPassword,
  verifyPassword,
  signToken,
  signSignupTicket,
  verifySignupTicket,
} from "../lib/auth.js";
import {
  consumeLoginCode,
  issueLoginCode,
  issueResetCode,
} from "../lib/loginCode.js";
import { getMailer } from "../mail/index.js";
import { verifyGoogleCredential } from "../lib/googleAuth.js";
import { recordAudit } from "../lib/audit.js";

const signupSchema = z.object({
  hotelName: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8),
});

// Build a URL-safe slug from a hotel name. Accents are stripped so Spanish
// names (ñ, á, …) produce clean ASCII slugs.
function slugify(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "hotel"
  );
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const verifyCodeSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "code must be 6 digits"),
});

const signupVerifySchema = z.object({
  ticket: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, "code must be 6 digits"),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  email: z.string().email(),
  code: z.string().regex(/^\d{6}$/, "code must be 6 digits"),
  newPassword: z.string().min(8),
});

const googleLoginSchema = z.object({ credential: z.string().min(10) });
const googleSignupSchema = z.object({
  credential: z.string().min(10),
  hotelName: z.string().min(1),
});

export const defaultAdminPermissions = {
  reservations: { view: true, create: true, update: true, cancel: true },
  rooms: { view: true, manage: true },
  rate_plans: { view: true, manage: true },
  guests: { view: true, manage: true },
  payments: { view: true, manage: true },
  reports: { view: true },
  users: { view: true, manage: true },
  housekeeping: { view: true, manage: true },
  settings: { view: true, manage: true },
};

// Create a hotel plus its first user (always 'admin'), deriving a unique
// name-based slug. Hotel + user creation happens unscoped (no tenant exists
// yet), but once the hotel row exists we set app.current_hotel_id within the
// same transaction before inserting into hotel_users — that table's RLS policy
// requires it even for the very first membership row of a brand new hotel.
async function createHotelWithAdmin(
  hotelName: string,
  email: string,
  account: {
    passwordHash?: string | null;
    authProvider?: string;
    googleSub?: string | null;
  },
) {
  const base = slugify(hotelName);
  const rows = await sqlUnscoped`
    select slug from hotels where slug = ${base} or slug like ${base + "-%"}
  `;
  const taken = new Set(rows.map((r) => r.slug as string));
  let slug = base;
  if (taken.has(slug)) {
    let n = 2;
    while (taken.has(`${base}-${n}`)) n++;
    slug = `${base}-${n}`;
  }

  // New hotels adopt the platform default currency (admin-configurable).
  const [ps] = await sqlUnscoped`
    select default_currency from platform_settings where id = 1
  `;
  const currency = (ps?.default_currency as string) ?? "USD";

  const insert = (hotelSlug: string) =>
    sqlUnscoped.begin(async (tx) => {
      const [hotel] = await tx`
        insert into hotels (name, slug, currency)
        values (${hotelName}, ${hotelSlug}, ${currency})
        returning id, name, slug
      `;
      await tx`select set_config('app.current_hotel_id', ${hotel.id}, true)`;
      const [user] = await tx`
        insert into users (email, password_hash, auth_provider, google_sub)
        values (${email}, ${account.passwordHash ?? null},
                ${account.authProvider ?? "password"}, ${account.googleSub ?? null})
        returning id, email
      `;
      await tx`
        insert into hotel_users (hotel_id, user_id, role, permissions)
        values (${hotel.id}, ${user.id}, 'admin', ${JSON.stringify(defaultAdminPermissions)}::jsonb)
      `;
      return { hotel, user };
    });

  try {
    return await insert(slug);
  } catch (err) {
    const e = err as { code?: string; constraint_name?: string };
    // A slug that raced to taken retries once; an email collision propagates
    // (the caller maps it to 409).
    if (e.code === "23505" && !String(e.constraint_name ?? "").includes("email")) {
      return await insert(`${base}-${Math.random().toString(36).slice(2, 6)}`);
    }
    throw err;
  }
}

// Tight per-IP limit for auth endpoints (brute-force / OTP-flood protection).
// Ignored when @fastify/rate-limit isn't registered (e.g. tests).
const authLimit = {
  config: { rateLimit: { max: 15, timeWindow: "1 minute" } },
};

export async function authRoutes(app: FastifyInstance) {
  // Signup step 1: validate, email a 6-digit code, and return a short-lived
  // signed ticket carrying the pending account. Nothing is written to the DB
  // yet — the hotel is only created once the code is confirmed (step 2), so a
  // fake or mistyped email leaves no orphan account.
  app.post("/auth/signup", authLimit, async (req, reply) => {
    const body = signupSchema.parse(req.body);

    // Honour the platform-wide "signups open" switch (closed beta / maintenance).
    const [settings] = await sqlUnscoped`
      select signups_open from platform_settings where id = 1
    `;
    if (settings && settings.signups_open === false) {
      return reply
        .code(403)
        .send({ error: "New signups are currently closed." });
    }

    const existing = await sqlUnscoped`
      select id from users where email = ${body.email}
    `;
    if (existing.length > 0) {
      return reply.code(409).send({ error: "Email already registered" });
    }

    const passwordHash = await hashPassword(body.password);
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const codeHash = await hashPassword(code);
    const ticket = signSignupTicket({
      hotelName: body.hotelName,
      email: body.email,
      passwordHash,
      codeHash,
    });
    try {
      await getMailer().sendVerificationCode(body.email, code);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[mail] signup code failed:", (err as Error).message);
      return reply
        .code(502)
        .send({ error: "Couldn't send the verification email. Please try again." });
    }

    return reply.send({ challenge: "code", email: body.email, ticket });
  });

  // Signup step 2: confirm the emailed code against the ticket, then create the
  // hotel + first admin user and issue the session token.
  app.post("/auth/signup/verify", authLimit, async (req, reply) => {
    const body = signupVerifySchema.parse(req.body);

    let ticket;
    try {
      ticket = verifySignupTicket(body.ticket);
    } catch {
      return reply
        .code(401)
        .send({ error: "Your signup session expired. Please sign up again." });
    }

    if (!(await verifyPassword(body.code, ticket.codeHash))) {
      return reply.code(401).send({ error: "Invalid or expired code" });
    }

    const existing = await sqlUnscoped`
      select id from users where email = ${ticket.email}
    `;
    if (existing.length > 0) {
      return reply.code(409).send({ error: "Email already registered" });
    }

    let result;
    try {
      result = await createHotelWithAdmin(ticket.hotelName, ticket.email, {
        passwordHash: ticket.passwordHash,
        authProvider: "password",
      });
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (e.code === "23505" && String(e.constraint_name ?? "").includes("email")) {
        return reply.code(409).send({ error: "Email already registered" });
      }
      throw err;
    }

    await recordAudit({
      action: "hotel.signup",
      actorType: "system",
      actorEmail: ticket.email,
      targetType: "hotel",
      targetId: result.hotel.id,
      targetLabel: result.hotel.name,
      metadata: { via: "password" },
    });

    const token = signToken({
      userId: result.user.id,
      hotelId: result.hotel.id,
      role: "admin",
    });

    return reply.code(201).send({ token, hotel: result.hotel });
  });

  // Step 1: check the password, then email a one-time code. No token yet.
  app.post("/auth/login", authLimit, async (req, reply) => {
    const body = loginSchema.parse(req.body);

    const [user] = await sqlUnscoped`
      select id, email, password_hash from users where email = ${body.email}
    `;
    if (!user || !(await verifyPassword(body.password, user.password_hash))) {
      return reply.code(401).send({ error: "Invalid email or password" });
    }

    // Only members can log into the staff app — check before spending a code.
    const [membership] = await withUserContext(
      user.id,
      (tx) => tx`
        select h.status from hotel_users hu
        join hotels h on h.id = hu.hotel_id
        where hu.user_id = ${user.id} limit 1
      `,
    );
    if (!membership) {
      return reply.code(403).send({ error: "User has no hotel membership" });
    }
    if (membership.status === "suspended") {
      return reply
        .code(403)
        .send({ error: "This hotel is suspended. Please contact support." });
    }

    try {
      await issueLoginCode(user.id, user.email);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[mail] login code failed:", (err as Error).message);
      return reply
        .code(502)
        .send({ error: "Couldn't send the login code. Please try again." });
    }
    return reply.send({ challenge: "code", email: user.email });
  });

  // Step 2: verify the emailed code and issue the 24h session token.
  app.post("/auth/verify-code", authLimit, async (req, reply) => {
    const body = verifyCodeSchema.parse(req.body);

    const [user] = await sqlUnscoped`
      select id from users where email = ${body.email}
    `;
    if (!user) return reply.code(401).send({ error: "Invalid or expired code" });

    if (!(await consumeLoginCode(user.id, body.code))) {
      return reply.code(401).send({ error: "Invalid or expired code" });
    }

    // See the hotel_users_self_lookup RLS policy for why this uses
    // withUserContext rather than a plain unscoped query.
    const [membership] = await withUserContext(user.id, (tx) => tx`
      select hu.hotel_id, hu.role, hu.permissions, h.status
      from hotel_users hu join hotels h on h.id = hu.hotel_id
      where hu.user_id = ${user.id} limit 1
    `);
    if (!membership) {
      return reply.code(403).send({ error: "User has no hotel membership" });
    }
    if (membership.status === "suspended") {
      return reply
        .code(403)
        .send({ error: "This hotel is suspended. Please contact support." });
    }

    const token = signToken({
      userId: user.id,
      hotelId: membership.hotel_id,
      role: membership.role,
    });
    return reply.send({ token, permissions: membership.permissions });
  });

  // Forgot password, step 1: email a reset code. Always responds the same way
  // (and only emails a code when the account actually exists) so the endpoint
  // can't be used to probe which emails are registered.
  app.post("/auth/forgot-password", authLimit, async (req, reply) => {
    const body = forgotPasswordSchema.parse(req.body);

    const [user] = await sqlUnscoped`
      select id, email from users where email = ${body.email}
    `;
    if (user) {
      const [membership] = await withUserContext(user.id, (tx) =>
        tx`select 1 from hotel_users where user_id = ${user.id} limit 1`,
      );
      if (membership) {
        try {
          await issueResetCode(user.id, user.email);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error("[mail] reset code failed:", (err as Error).message);
        }
      }
    }

    return reply.send({ challenge: "code", email: body.email });
  });

  // Forgot password, step 2: verify the code, set the new password, and sign in.
  app.post("/auth/reset-password", authLimit, async (req, reply) => {
    const body = resetPasswordSchema.parse(req.body);

    const [user] = await sqlUnscoped`
      select id from users where email = ${body.email}
    `;
    if (!user) return reply.code(401).send({ error: "Invalid or expired code" });

    if (!(await consumeLoginCode(user.id, body.code))) {
      return reply.code(401).send({ error: "Invalid or expired code" });
    }

    const passwordHash = await hashPassword(body.newPassword);
    await sqlUnscoped`
      update users set password_hash = ${passwordHash} where id = ${user.id}
    `;

    const [membership] = await withUserContext(user.id, (tx) => tx`
      select hu.hotel_id, hu.role, hu.permissions, h.status
      from hotel_users hu join hotels h on h.id = hu.hotel_id
      where hu.user_id = ${user.id} limit 1
    `);
    if (!membership) {
      return reply.code(403).send({ error: "User has no hotel membership" });
    }
    if (membership.status === "suspended") {
      return reply
        .code(403)
        .send({ error: "This hotel is suspended. Please contact support." });
    }

    const token = signToken({
      userId: user.id,
      hotelId: membership.hotel_id,
      role: membership.role,
    });
    return reply.send({ token, permissions: membership.permissions });
  });

  // ── Google sign-in (OpenID Connect ID-token flow) ───────────────────
  // Google has already authenticated the user, so these issue a session token
  // directly — no emailed OTP step.
  app.post("/auth/google/login", authLimit, async (req, reply) => {
    const { credential } = googleLoginSchema.parse(req.body);
    let identity;
    try {
      identity = await verifyGoogleCredential(credential);
    } catch {
      return reply
        .code(401)
        .send({ error: "Google sign-in failed. Please try again." });
    }

    const [user] = await sqlUnscoped`
      select id, google_sub from users where email = ${identity.email}
    `;
    if (!user) {
      return reply
        .code(404)
        .send({ error: "No account for this Google email. Sign up first." });
    }

    const [membership] = await withUserContext(user.id, (tx) => tx`
      select hu.hotel_id, hu.role, hu.permissions, h.status
      from hotel_users hu join hotels h on h.id = hu.hotel_id
      where hu.user_id = ${user.id} limit 1
    `);
    if (!membership) {
      return reply.code(403).send({ error: "User has no hotel membership" });
    }
    if (membership.status === "suspended") {
      return reply
        .code(403)
        .send({ error: "This hotel is suspended. Please contact support." });
    }

    // Pin the Google identity on first Google sign-in (email verified by
    // Google), so the account is linked to it going forward.
    if (!user.google_sub) {
      await sqlUnscoped`
        update users set google_sub = ${identity.sub} where id = ${user.id}
      `;
    }

    const token = signToken({
      userId: user.id,
      hotelId: membership.hotel_id,
      role: membership.role,
    });
    return reply.send({ token, permissions: membership.permissions });
  });

  app.post("/auth/google/signup", authLimit, async (req, reply) => {
    const { credential, hotelName } = googleSignupSchema.parse(req.body);

    const [settings] = await sqlUnscoped`
      select signups_open from platform_settings where id = 1
    `;
    if (settings && settings.signups_open === false) {
      return reply
        .code(403)
        .send({ error: "New signups are currently closed." });
    }

    let identity;
    try {
      identity = await verifyGoogleCredential(credential);
    } catch {
      return reply
        .code(401)
        .send({ error: "Google sign-in failed. Please try again." });
    }

    const existing = await sqlUnscoped`
      select id from users where email = ${identity.email}
    `;
    if (existing.length > 0) {
      return reply.code(409).send({
        error: "An account with this email already exists. Sign in instead.",
      });
    }

    let result;
    try {
      result = await createHotelWithAdmin(hotelName, identity.email, {
        passwordHash: null,
        authProvider: "google",
        googleSub: identity.sub,
      });
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (
        e.code === "23505" &&
        String(e.constraint_name ?? "").includes("email")
      ) {
        return reply
          .code(409)
          .send({ error: "An account with this email already exists." });
      }
      throw err;
    }

    await recordAudit({
      action: "hotel.signup",
      actorType: "system",
      actorEmail: identity.email,
      targetType: "hotel",
      targetId: result.hotel.id,
      targetLabel: result.hotel.name,
      metadata: { via: "google" },
    });

    const token = signToken({
      userId: result.user.id,
      hotelId: result.hotel.id,
      role: "admin",
    });
    return reply.code(201).send({ token, hotel: result.hotel });
  });
}
