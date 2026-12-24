import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type { ReservationRoomStatus } from "../types";

// ── Bulk reservation import (migrating off another PMS) ──────────────
// Turns a parsed CSV (see csv.ts) into the payload the /reservations/import
// endpoint expects, with a built-in Little Hotelier column preset. One source
// row = one booking (a reservation folder) that may hold several rooms.

// The target fields the importer needs, each mapped to a source column header.
export type ImportField =
  | "externalId"
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "checkIn"
  | "checkOut"
  | "status"
  | "channel"
  | "roomTypes"
  | "roomNumbers"
  | "total";

export type FieldMap = Partial<Record<ImportField, string>>;

export const IMPORT_FIELDS: {
  field: ImportField;
  label: string;
  required: boolean;
  hint?: string;
}[] = [
  { field: "externalId", label: "Booking reference", required: false, hint: "Used to skip rows already imported" },
  { field: "firstName", label: "Guest first name", required: true },
  { field: "lastName", label: "Guest last name", required: false },
  { field: "email", label: "Guest email", required: false },
  { field: "phone", label: "Guest phone", required: false },
  { field: "checkIn", label: "Check-in", required: true },
  { field: "checkOut", label: "Check-out", required: true },
  { field: "status", label: "Booking status", required: false },
  { field: "channel", label: "Channel", required: false },
  { field: "roomTypes", label: "Room type(s)", required: false, hint: "Comma-separated for multi-room bookings" },
  { field: "roomNumbers", label: "Room number(s)", required: false, hint: "Comma-separated for multi-room bookings" },
  { field: "total", label: "Total amount", required: false },
];

// Little Hotelier's reservation export column names.
export const LITTLE_HOTELIER_PRESET: FieldMap = {
  externalId: "Booking Reference",
  firstName: "Guest first name",
  lastName: "Guest last name",
  email: "Guest email",
  phone: "Guest phone number",
  checkIn: "Check-in",
  checkOut: "Check-out",
  status: "Booking status",
  channel: "Channel name",
  roomTypes: "Room type",
  roomNumbers: "Rooms",
  total: "Total amount",
};

// Recognise a Little Hotelier export from its headers so we can auto-apply the
// preset. A couple of signature columns are enough.
export function looksLikeLittleHotelier(headers: string[]): boolean {
  const set = new Set(headers);
  return set.has("Booking Reference") && set.has("Room type") && set.has("Rooms");
}

// Build a best-effort mapping: start from the LH preset for any column that
// exists, so a near-LH export still lands mostly mapped.
export function autoMap(headers: string[]): FieldMap {
  const present = new Set(headers);
  const map: FieldMap = {};
  for (const [field, col] of Object.entries(LITTLE_HOTELIER_PRESET)) {
    if (present.has(col)) map[field as ImportField] = col;
  }
  return map;
}

// Little Hotelier status strings → our reservation_rooms status.
export function mapStatus(raw: string): ReservationRoomStatus {
  const s = raw.trim().toLowerCase();
  if (s.startsWith("cancel")) return "cancelled";
  if (s.includes("no") && s.includes("show")) return "no_show";
  if (s === "checked-out" || s === "checked out" || s === "departed")
    return "checked_out";
  if (s === "checked-in" || s === "checked in" || s === "in house" || s === "arrived")
    return "checked_in";
  // "Confirmed", "New", "Pending", blank, anything else → an upcoming stay.
  return "confirmed";
}

// Parse a Little Hotelier date ("DD/MM/YYYY", optionally with a time) into
// "YYYY-MM-DD". Returns null if it doesn't look like a date.
export function parseDmyDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const day = Number(d);
  const month = Number(mo);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${month.toString().padStart(2, "0")}-${day
    .toString()
    .padStart(2, "0")}`;
}

// Dollars string like "750.0" → integer cents, clamped non-negative (the API
// rejects negative rates). NaN-safe.
export function dollarsToCents(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : 0;
}

// Mirrors Zod 4.x's email validator (the API uses `z.string().email()`), so any
// address we keep will pass server validation. It's ASCII-only, which rejects
// accented domains/locals (e.g. "diseñafuturo.com") — those are dropped and the
// booking is imported without an email rather than failing the whole batch.
const EMAIL_RE =
  /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;

export function isValidEmail(raw: string): boolean {
  return EMAIL_RE.test(raw);
}

// Split a comma-separated list cell into trimmed, non-empty parts.
function splitList(raw: string): string[] {
  return raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

export interface ImportRoomInput {
  roomNumber?: string;
  roomTypeName?: string;
  rateCents: number;
}

export interface ImportRowInput {
  externalId?: string;
  guest: { firstName: string; lastName: string; email?: string; phone?: string };
  checkIn: string;
  checkOut: string;
  status: ReservationRoomStatus;
  channel?: string;
  rooms: ImportRoomInput[];
}

export interface ImportBody {
  channel?: string;
  source?: string;
  rows: ImportRowInput[];
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: number;
  results: {
    row: number;
    status: "imported" | "skipped" | "error";
    bookingRef?: string;
    reason?: string;
  }[];
}

// A single room within a preview row, with how it was resolved.
export interface PreviewRoom {
  label: string; // the room number, or the type name when matched by type
  resolvedBy: "number" | "type" | "none";
}

// How the hotel's inventory is identified when validating a preview.
export interface Inventory {
  roomNumbers: Set<string>; // existing room numbers (as strings)
  roomTypeNames: Set<string>; // existing room-type names, lowercased + NFC
}

export interface PreviewRow {
  index: number; // 0-based source data-row index, for messages
  guestName: string;
  email: string;
  checkIn: string;
  checkOut: string;
  status: ReservationRoomStatus;
  channel: string;
  rooms: PreviewRoom[];
  totalCents: number;
  kind: "ok" | "warn" | "error";
  issues: string[];
  // The payload to send — present unless kind === "error".
  payload?: ImportRowInput;
}

const norm = (s: string) => s.normalize("NFC").trim().toLowerCase();

// Evenly split a booking total across N rooms (remainder on the first), so the
// per-room rates sum back to the booking total.
function splitRate(totalCents: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(totalCents / n);
  const out = new Array(n).fill(base);
  out[0] += totalCents - base * n;
  return out;
}

// Turn parsed CSV rows + a field map into validated preview rows.
export function buildPreview(
  csvRows: Record<string, string>[],
  map: FieldMap,
  inv: Inventory,
): PreviewRow[] {
  const col = (row: Record<string, string>, f: ImportField) =>
    map[f] ? (row[map[f]!] ?? "").trim() : "";

  return csvRows.map((row, index) => {
    const firstName = col(row, "firstName");
    const lastName = col(row, "lastName");
    const email = col(row, "email");
    const phone = col(row, "phone");
    const guestName = `${firstName} ${lastName}`.trim() || "(no name)";

    const checkIn = parseDmyDate(col(row, "checkIn")) ?? "";
    const checkOut = parseDmyDate(col(row, "checkOut")) ?? "";
    const status = mapStatus(col(row, "status"));
    const channel = col(row, "channel");
    const totalCents = dollarsToCents(col(row, "total"));

    const typeNames = splitList(col(row, "roomTypes"));
    const numbers = splitList(col(row, "roomNumbers"));
    const count = Math.max(typeNames.length, numbers.length);
    const rates = splitRate(totalCents, Math.max(count, 1));

    const issues: string[] = [];
    let hasError = false;
    let hasWarn = false;
    const fail = (msg: string) => {
      if (!issues.includes(msg)) issues.push(msg);
      hasError = true;
    };
    const warn = (msg: string) => {
      if (!issues.includes(msg)) issues.push(msg);
      hasWarn = true;
    };

    const emailOk = email !== "" && isValidEmail(email);

    if (!firstName) fail("Missing guest first name");
    if (!checkIn || !checkOut) fail("Missing or unreadable check-in/check-out");
    else if (checkOut <= checkIn) fail("Check-out is not after check-in");
    if (count === 0) fail("No room on this booking");
    if (!email) warn("No email — guest created without one");
    else if (!emailOk) warn("Invalid email — importing without it");
    if (typeNames.length && numbers.length && typeNames.length !== numbers.length)
      warn("Room types and room numbers don't line up — matched by position");

    // Resolve each room: prefer the explicit number, fall back to the type.
    const rooms: PreviewRoom[] = [];
    const payloadRooms: ImportRoomInput[] = [];
    for (let i = 0; i < count; i++) {
      const number = numbers[i];
      const typeName = typeNames[i];
      const rateCents = rates[i] ?? 0;

      if (number && inv.roomNumbers.has(number)) {
        rooms.push({ label: number, resolvedBy: "number" });
        payloadRooms.push({ roomNumber: number, rateCents });
      } else if (typeName && inv.roomTypeNames.has(norm(typeName))) {
        rooms.push({ label: typeName, resolvedBy: "type" });
        payloadRooms.push({ roomTypeName: typeName, rateCents });
        if (number)
          warn(`Room ${number} not found — will use any free "${typeName}"`);
        else warn(`Will assign a free "${typeName}" room`);
      } else {
        const label = number || typeName || "(unknown)";
        rooms.push({ label, resolvedBy: "none" });
        fail(
          typeName
            ? `Room type "${typeName}" doesn't exist in this hotel`
            : `Room "${number}" doesn't exist and no room type given`,
        );
      }
    }

    const kind: PreviewRow["kind"] = hasError
      ? "error"
      : hasWarn
        ? "warn"
        : "ok";

    const preview: PreviewRow = {
      index,
      guestName,
      email,
      checkIn,
      checkOut,
      status,
      channel,
      rooms,
      totalCents,
      kind,
      issues,
    };

    if (!hasError) {
      const externalId = col(row, "externalId");
      preview.payload = {
        externalId: externalId || undefined,
        guest: {
          firstName,
          lastName,
          email: emailOk ? email : undefined,
          phone: phone || undefined,
        },
        checkIn,
        checkOut,
        status,
        channel: channel || undefined,
        rooms: payloadRooms,
      };
    }
    return preview;
  });
}

export function useImportReservations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ImportBody) =>
      api.post<ImportResult>("/reservations/import", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["guests"] });
    },
  });
}
