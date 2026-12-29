import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requirePermission } from "../middleware/requirePermission.js";

const createRoomSchema = z.object({
  roomTypeId: z.string().uuid(),
  roomNumber: z.string().min(1),
  floor: z.number().int().optional(),
  status: z.string().optional(),
});

const updateRoomSchema = z
  .object({
    roomNumber: z.string().min(1).optional(),
    floor: z.number().int().nullable().optional(), // null clears it
    roomTypeId: z.string().uuid().optional(),
    status: z.string().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "At least one field must be provided",
  });

// Setting up rooms is an admin/manage task. (Housekeeping-status changes are an
// everyday operations action and live in housekeeping.ts.)
const canManageRooms = requirePermission("rooms", "manage");

// Two rooms can't share a number (unique per hotel).
const isDuplicate = (err: unknown) =>
  (err as { code?: string })?.code === "23505";

export async function roomRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.post("/rooms", { preHandler: canManageRooms }, async (req, reply) => {
    const body = createRoomSchema.parse(req.body);

    const [room] = await withTenant(req.hotelId, (tx) =>
      tx`
        insert into rooms (hotel_id, room_type_id, room_number, floor${body.status ? tx`, status` : tx``})
        values (${req.hotelId}, ${body.roomTypeId}, ${body.roomNumber}, ${body.floor ?? null}${body.status ? tx`, ${body.status}` : tx``})
        returning *
      `,
    ).catch((err: unknown) => {
      if (isDuplicate(err)) return [];
      throw err;
    });

    if (!room) {
      return reply
        .code(409)
        .send({ error: `Room ${body.roomNumber} already exists.` });
    }

    return reply.code(201).send(room);
  });

  app.get("/rooms", async (req) => {
    return withTenant(req.hotelId, (tx) =>
      tx`
        select r.*, rt.name as room_type_name
        from rooms r
        join room_types rt on rt.id = r.room_type_id
        order by r.room_number
      `,
    );
  });

  app.get<{ Params: { id: string } }>("/rooms/:id", async (req, reply) => {
    const [room] = await withTenant(req.hotelId, (tx) =>
      tx`select * from rooms where id = ${req.params.id}`,
    );

    if (!room) {
      return reply.code(404).send({ error: "Room not found" });
    }

    return room;
  });

  app.patch<{ Params: { id: string } }>(
    "/rooms/:id",
    { preHandler: canManageRooms },
    async (req, reply) => {
      const body = updateRoomSchema.parse(req.body);

      const [updated] = await withTenant(req.hotelId, (tx) =>
        tx`update rooms set
          room_number = coalesce(${body.roomNumber ?? null}, room_number),
          floor = ${body.floor === undefined ? tx`floor` : body.floor},
          room_type_id = coalesce(${body.roomTypeId ?? null}, room_type_id),
          status = coalesce(${body.status ?? null}, status)
          where id = ${req.params.id}
          returning *`,
      ).catch((err: unknown) => {
        if (isDuplicate(err)) return null;
        throw err;
      }) ?? [null];

      if (updated === null) {
        return reply
          .code(409)
          .send({ error: `Room ${body.roomNumber} already exists.` });
      }

      if (!updated) {
        return reply.code(404).send({ error: "Room not found" });
      }

      return updated;
    },
  );

  app.delete<{ Params: { id: string } }>(
    "/rooms/:id",
    { preHandler: canManageRooms },
    async (req, reply) => {
      const { id } = req.params;
      const result = await withTenant(req.hotelId, async (tx) => {
        // Deleting a room cascades to its bookings, so never do it while any
        // point at it, past ones included.
        const [deleted] = await tx`
          delete from rooms where id = ${id}
            and not exists (select 1 from reservation_rooms where room_id = ${id})
          returning id
        `;
        if (deleted) return "deleted";
        const [room] = await tx`select id from rooms where id = ${id}`;
        return room ? "booked" : "missing";
      });

      if (result === "missing") {
        return reply.code(404).send({ error: "Room not found" });
      }
      if (result === "booked") {
        return reply.code(409).send({
          error:
            "This room has bookings, so it can't be deleted. Set it to out of order to stop using it.",
        });
      }

      return reply.code(204).send();
    },
  );
}
