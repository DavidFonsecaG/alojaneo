import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../db.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requirePermission } from "../middleware/requirePermission.js";
import {
  deleteObject,
  parseDataUrl,
  photoKey,
  publicUrl,
  r2Configured,
  sniffImageType,
  uploadObject,
} from "../storage/r2.js";

// Room-type setup (create/edit + photos) is an admin/manage task.
const canManageRooms = requirePermission("rooms", "manage");

const roomTypeBodySchema = z.object({
  name: z.string().min(1),
  maxOccupancy: z.number().int().positive().default(2),
  description: z.string().optional(),
  amenities: z.array(z.string()).default([]),
});

// The client still uploads a base64 data URL; when R2 is configured the server
// offloads the bytes to object storage and stores only the URL (see storage/r2).
const photoBodySchema = z.object({
  dataUrl: z.string().min(1).max(12_000_000),
});

// A single upload can be several MB (base64) — well past Fastify's 1MB default.
const PHOTO_BODY_LIMIT = 12 * 1024 * 1024;

export async function roomTypeRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAuth);

  app.get("/room-types", async (req) => {
    return withTenant(req.hotelId, (tx) =>
      tx`select id, name, max_occupancy, description, amenities, created_at
         from room_types order by name`,
    );
  });

  app.post("/room-types", { preHandler: canManageRooms }, async (req, reply) => {
    const body = roomTypeBodySchema.parse(req.body);

    const [roomType] = await withTenant(req.hotelId, (tx) =>
      tx`
        insert into room_types (hotel_id, name, max_occupancy, description, amenities)
        values (${req.hotelId}, ${body.name}, ${body.maxOccupancy},
                ${body.description ?? null}, ${tx.json(body.amenities)})
        returning id, name, max_occupancy, description, amenities, created_at
      `,
    );

    return reply.code(201).send(roomType);
  });

  app.put(
    "/room-types/:id",
    { preHandler: canManageRooms },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const body = roomTypeBodySchema.parse(req.body);

      const [roomType] = await withTenant(req.hotelId, (tx) =>
        tx`
          update room_types set
            name = ${body.name},
            max_occupancy = ${body.maxOccupancy},
            description = ${body.description ?? null},
            amenities = ${tx.json(body.amenities)}
          where id = ${id}
          returning id, name, max_occupancy, description, amenities, created_at
        `,
      );

      if (!roomType)
        return reply.code(404).send({ error: "Room type not found" });
      return roomType;
    },
  );

  // ── Photos ─────────────────────────────────────────────────────────
  app.get("/room-types/:id/photos", async (req) => {
    const { id } = req.params as { id: string };
    // coalesce(url, data_url): R2-backed photos serve their public URL, legacy
    // base64 photos serve their inline data URL — both land in `data_url`.
    return withTenant(req.hotelId, (tx) =>
      tx`select id, coalesce(url, data_url) as data_url, sort_order
         from room_type_photos
         where room_type_id = ${id}
         order by sort_order, created_at`,
    );
  });

  app.post(
    "/room-types/:id/photos",
    { bodyLimit: PHOTO_BODY_LIMIT, preHandler: canManageRooms },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const body = photoBodySchema.parse(req.body);

      // Verify the room type belongs to this tenant before any upload (RLS makes
      // another hotel's type invisible), so we never store an orphan object.
      const exists = await withTenant(req.hotelId, async (tx) => {
        const [type] = await tx`select id from room_types where id = ${id}`;
        return !!type;
      });
      if (!exists) return reply.code(404).send({ error: "Room type not found" });

      // Validate the image by magic bytes (block SVG/HTML XSS payloads), whether
      // it goes to R2 or is stored inline. Use the sniffed type, not the client's.
      const parsed = parseDataUrl(body.dataUrl);
      if (!parsed) return reply.code(400).send({ error: "Invalid image data." });
      const imageType = sniffImageType(parsed.bytes);
      if (!imageType) {
        return reply.code(400).send({
          error: "Unsupported image type. Use JPEG, PNG, WebP, or GIF.",
        });
      }
      const ext = imageType.split("/")[1];

      // Offload to R2 when configured; otherwise keep the inline base64 (legacy).
      let dataUrl: string | null = null;
      let url: string | null = null;
      let storageKey: string | null = null;
      if (r2Configured()) {
        storageKey = photoKey(req.hotelId, id, ext);
        try {
          await uploadObject(storageKey, parsed.bytes, imageType);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error("[r2] photo upload failed:", (err as Error).message);
          return reply
            .code(502)
            .send({ error: "Couldn't store the image. Please try again." });
        }
        url = publicUrl(storageKey);
      } else {
        // Inline base64 fallback — re-encode with the verified type.
        dataUrl = `data:${imageType};base64,${parsed.bytes.toString("base64")}`;
      }

      const [photo] = await withTenant(req.hotelId, (tx) =>
        tx`
          insert into room_type_photos (hotel_id, room_type_id, data_url, url, storage_key, sort_order)
          values (
            ${req.hotelId}, ${id}, ${dataUrl}, ${url}, ${storageKey},
            (select coalesce(max(sort_order) + 1, 0) from room_type_photos where room_type_id = ${id})
          )
          returning id, coalesce(url, data_url) as data_url, sort_order
        `,
      );

      return reply.code(201).send(photo);
    },
  );

  app.delete(
    "/room-type-photos/:id",
    { preHandler: canManageRooms },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const rows = await withTenant(req.hotelId, (tx) =>
        tx`delete from room_type_photos where id = ${id} returning id, storage_key`,
      );
      if (rows.length === 0)
        return reply.code(404).send({ error: "Photo not found" });
      // Best-effort removal of the stored object (legacy base64 rows have none).
      const key = rows[0].storage_key as string | null;
      if (key) {
        await deleteObject(key).catch((err) => {
          // eslint-disable-next-line no-console
          console.warn("[r2] photo delete failed:", (err as Error).message);
        });
      }
      return reply.code(204).send();
    },
  );
}
