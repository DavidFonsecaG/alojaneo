// API response shapes for the public booking endpoints
// (apps/api/src/routes/publicBooking.ts). Hand-written to keep this app
// decoupled from the server.

// GET /public/:hotelSlug — hotel info + branding for the engine.
export interface HotelInfo {
  name: string;
  slug: string;
  currency: string;
  bannerUrl: string | null;
  bannerPosition: number; // 0–100 (%) vertical focal point
  accentColor: string | null;
  // Up-front deposit policy, so checkout can show what's charged now.
  deposit: { type: string | null; percentage: number | null };
  // Payment gateway (public bits only). tokenRequired = collect a card and
  // tokenise it client-side before booking (Kushki embedded flow).
  payment: {
    provider: string | null; // null: this hotel can't charge cards
    publicKey: string | null;
    enabled: boolean;
    tokenRequired: boolean;
    test: boolean; // SDK inTestEnvironment flag (UAT vs. production)
  };
}

// One entry of GET /public/:hotelSlug/availability
export interface AvailabilityRatePlan {
  id: string;
  name: string;
  baseRateCents: number;
  cancellationPolicy: string | null;
  currency: string;
}

export interface AvailabilityRoomType {
  id: string;
  name: string;
  maxOccupancy: number;
  description: string | null;
  amenities: string[];
  photos: string[]; // base64 data URLs (MVP)
}

export interface AvailabilityItem {
  roomType: AvailabilityRoomType;
  availableCount: number;
  ratePlans: AvailabilityRatePlan[];
}

// One chosen room + rate plan. Several lines are allowed, including repeats of
// the same type: the API books one room per line.
export interface CartLine {
  key: string;
  item: AvailabilityItem;
  ratePlan: AvailabilityRatePlan;
}

// Search parameters that drive availability.
export interface SearchParams {
  checkIn: string; // YYYY-MM-DD
  checkOut: string; // YYYY-MM-DD
  guests: number;
}

// POST /public/:hotelSlug/bookings body
export interface BookingRequest {
  guest: {
    firstName: string;
    lastName: string;
    email: string;
    phone?: string;
  };
  rooms: { roomTypeId: string; ratePlanId: string }[];
  checkIn: string;
  checkOut: string;
  // Card token from the gateway SDK (Kushki), when the hotel requires one.
  paymentToken?: string;
}

export interface BookingPayment {
  status: "none" | "pending" | "completed" | "failed";
  amountCents: number; // charged up front now
  balanceDueCents: number; // remaining, due at the property
  method: string | null; // gateway name, e.g. "mock"
  transactionId: string | null;
}

// Returned by confirm-payment after the guest comes back from the gateway.
export interface PaymentConfirmResult {
  status: "completed";
  bookingRef: string;
  paidCents?: number;
  balanceCents?: number;
}

// POST /public/:hotelSlug/bookings response
export interface BookingConfirmation {
  reservationId: string;
  bookingRef: string;
  hotelName: string;
  guest: { firstName: string; lastName: string; email: string };
  checkIn: string;
  checkOut: string;
  totalAmountCents: number;
  currency: string;
  payment: BookingPayment;
  // Present when the gateway needs the guest to pay on a hosted page.
  redirectUrl?: string | null;
  rooms: {
    id: string;
    roomId: string;
    ratePlanId: string;
    rateCents: number;
    checkIn: string;
    checkOut: string;
    status: string;
  }[];
}
