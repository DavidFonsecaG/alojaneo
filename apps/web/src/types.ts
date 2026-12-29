// API response shapes. These mirror what apps/api returns; kept hand-written
// (rather than shared from the server) to keep the web app decoupled.

export type Role = "admin" | "general";

export type ReservationRoomStatus =
  | "confirmed"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  | "no_show";

// Aggregated status the reservations list endpoint computes across rooms.
export type ReservationSummaryStatus =
  | "confirmed"
  | "active"
  | "checked_out"
  | "cancelled"
  | "no_show";

export interface AuthHotel {
  id: string;
  name: string;
  slug: string;
}

export interface LoginResponse {
  token: string;
  permissions: Record<string, Record<string, boolean>> | null;
}

// POST /auth/login now returns a challenge — the code is emailed, and
// POST /auth/verify-code exchanges it for the token.
export interface LoginChallenge {
  challenge: "code";
  email: string;
}

// POST /auth/signup now emails a code and returns a ticket; the account is
// created by POST /auth/signup/verify, which returns SignupResponse.
export interface SignupChallenge {
  challenge: "code";
  email: string;
  ticket: string;
}

export interface SignupResponse {
  token: string;
  hotel: AuthHotel;
}

// GET /reservations — one row per reservation "folder".
export interface ReservationListItem {
  id: string;
  booking_ref: string;
  guest_id: string;
  total_amount_cents: number | null;
  source: string;
  created_by: string | null;
  created_at: string;
  guest_first_name: string;
  guest_last_name: string;
  room_count: number;
  check_in: string | null;
  check_out: string | null;
  status: ReservationSummaryStatus;
  // Absent while an older API is still being replaced by this version.
  rooms?: ReservationListRoom[];
  // Null when this user may not see payments.
  paid_cents?: number | null;
}

// One room of a booking, as the reservations list needs it.
export interface ReservationListRoom {
  id: string;
  room_id: string;
  room_number: string;
  housekeeping_status: string;
  status: ReservationRoomStatus;
  check_in: string;
  check_out: string;
}

// A single room-stay inside a reservation.
export interface ReservationRoom {
  id: string;
  room_id: string;
  rate_plan_id: string | null;
  rate_cents: number;
  check_in: string;
  check_out: string;
  status: ReservationRoomStatus;
  created_at: string;
  room_number?: string;
}

// GET /reservations/timeline — one row per room-stay overlapping the window,
// flattened with room number + guest name for the tape-chart lanes.
export interface TimelineStay {
  id: string;
  reservation_id: string;
  room_id: string;
  rate_cents: number;
  check_in: string;
  check_out: string;
  status: ReservationRoomStatus;
  room_number: string;
  guest_first_name: string;
  guest_last_name: string;
}

export interface ReservationNote {
  id: string;
  reservation_id: string;
  user_id: string;
  body: string;
  created_at: string;
  user_email: string;
}

// GET /reservations/:id
export interface ReservationDetail {
  id: string;
  booking_ref: string;
  guest_id: string;
  total_amount_cents: number | null;
  source: string;
  external_reservation_id: string | null;
  channel: string | null;
  created_by: string | null;
  created_at: string;
  guest_first_name: string;
  guest_last_name: string;
  rooms: ReservationRoom[];
  notes: ReservationNote[];
}

export type PaymentMethod = "cash" | "credit_card" | "bank_transfer";
export type PaymentStatus = "pending" | "completed" | "refunded" | "failed";

// GET /payments — payments recorded against a reservation. `method` is a
// manual method (cash/…) or a gateway name (e.g. "mock"), so it's a free
// string. The ledger view also gets the joined booking ref + guest name.
export interface Payment {
  id: string;
  reservation_id: string;
  amount_cents: number; // negative for refund rows
  currency: string;
  method: string;
  provider?: string | null; // kushki | payphone | manual | mock
  kind?: string; // 'charge' | 'refund'
  parent_payment_id?: string | null; // the charge a refund belongs to
  status: PaymentStatus;
  reference: string | null;
  created_at: string;
  booking_ref?: string;
  guest_first_name?: string;
  guest_last_name?: string;
}

// GET /hotel/profile — identity + public booking-engine branding.
export interface HotelProfile {
  id: string;
  name: string;
  slug: string;
  banner_url: string | null;
  banner_position: number; // 0–100 (%) vertical focal point
  accent_color: string | null;
  created_at: string;
}

// Granular permissions: { module: { action: boolean } }.
export type PermissionMatrix = Record<string, Record<string, boolean>>;

// GET /users — a hotel member (hotel_users row joined to the user's email).
export interface HotelUser {
  id: string; // hotel_users id
  user_id: string;
  email: string;
  role: Role;
  permissions: PermissionMatrix | null;
  created_at: string;
}

export type DepositPolicyType = "none" | "percentage" | "full";

// GET /hotel/settings
export interface HotelSettings {
  deposit_policy_type: DepositPolicyType;
  deposit_percentage: number | null;
  tax_rate: number | null;
  tourism_tax_rate: number | null;
  currency: string;
}

export interface Guest {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  document_type: string | null;
  document_number: string | null;
  created_at: string;
}

export interface RoomType {
  id: string;
  name: string;
  max_occupancy: number;
  description: string | null;
  amenities: string[];
  created_at: string;
}

// A marketing photo for a room type (base64 data URL for the MVP).
export interface RoomTypePhoto {
  id: string;
  data_url: string;
  sort_order: number;
}

export interface Room {
  id: string;
  room_type_id: string;
  room_number: string;
  floor: number | null;
  status: string;
  housekeeping_status: string;
  created_at: string;
  room_type_name?: string;
}

export interface RatePlan {
  id: string;
  room_type_id: string;
  name: string;
  base_rate_cents: number;
  currency: string;
  cancellation_policy: string | null;
  min_stay: number | null;
  max_stay: number | null;
  bookable_online: boolean;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
}

// ── Dashboard ────────────────────────────────────────────────────────
export interface DashboardArrival {
  reservation_id: string;
  reservation_room_id: string;
  booking_ref: string;
  first_name: string;
  last_name: string;
  check_in: string;
  status: ReservationRoomStatus;
  room_number: string;
  room_type_name: string;
}

export interface DashboardStatusEvent {
  created_at: string;
  new_status: ReservationRoomStatus;
  room_number: string;
  first_name: string;
  last_name: string;
}

export interface DashboardBooking {
  created_at: string;
  first_name: string;
  last_name: string;
}

export interface DashboardData {
  // `occupied` = rooms booked for tonight; `inHouse` = rooms with a guest
  // checked in right now.
  roomStatus: {
    total: number;
    occupied: number;
    available: number;
    inHouse: number;
  };
  departuresToday: number;
  revenueToday: { cents: number; currency: string };
  arrivingToday: DashboardArrival[];
  departingToday: DashboardDeparture[];
  roomBoard: DashboardRoomBoardItem[];
  recentStatusEvents: DashboardStatusEvent[];
  recentBookings: DashboardBooking[];
}

export interface DashboardDeparture {
  reservation_id: string;
  reservation_room_id: string;
  booking_ref: string;
  first_name: string;
  last_name: string;
  check_out: string;
  status: ReservationRoomStatus;
  room_number: string;
  room_type_name: string;
}

// One room's state for the dashboard room board. `stay_status` (+ the dates)
// is null when nothing covers today; the UI derives the display state from
// these together with `housekeeping_status`.
export interface DashboardRoomBoardItem {
  room_id: string;
  room_number: string;
  floor: number | null;
  room_type_name: string;
  housekeeping_status: string;
  stay_status: ReservationRoomStatus | null;
  check_in: string | null;
  check_out: string | null;
  guest_last_name: string | null;
  // Whoever is checked in right now (null when the room is empty).
  occupant_last_name: string | null;
  occupant_check_out: string | null;
  // Optional: an API from before the clickable board does not send these.
  room_status?: string;
  reservation_id?: string | null;
  reservation_room_id?: string | null;
  guest_first_name?: string | null;
  occupant_reservation_id?: string | null;
  occupant_reservation_room_id?: string | null;
  occupant_first_name?: string | null;
  occupant_check_in?: string | null;
  // First booking after today, so a free room can say until when.
  next_check_in?: string | null;
}

export type OccupancySpan = "day" | "week" | "month";

export interface OccupancyPoint {
  date: string;
  occupied: number;
}

export interface OccupancyData {
  total: number;
  span: OccupancySpan;
  series: OccupancyPoint[];
}
