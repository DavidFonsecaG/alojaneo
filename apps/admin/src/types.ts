export interface LoginChallenge {
  challenge: "code";
  email: string;
}

export interface PlatformToken {
  token: string;
}

export type HotelStatus = "active" | "suspended";

// GET /platform/hotels
export interface PlatformHotel {
  id: string;
  name: string;
  slug: string;
  currency: string;
  deposit_policy_type: string;
  deposit_percentage: number | null;
  status: HotelStatus;
  has_banner: boolean;
  booking_seq: number;
  created_at: string;
}

export interface HotelMember {
  id: string;
  role: "admin" | "general";
  email: string;
  created_at: string;
}

// GET /platform/hotels/:id
export interface PlatformHotelDetail {
  id: string;
  name: string;
  slug: string;
  currency: string;
  deposit_policy_type: string;
  deposit_percentage: number | null;
  status: HotelStatus;
  booking_seq: number;
  created_at: string;
  users: HotelMember[];
  counts: { rooms: number; reservations: number; guests: number };
}

// GET /platform/settings
export interface PlatformSettings {
  signups_open: boolean;
  default_currency: string;
  announcement: string | null;
  updated_at: string | null;
}

// GET /platform/audit
export interface AuditEvent {
  id: string;
  actor_type: string;
  actor_email: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}
