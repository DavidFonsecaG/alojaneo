import { useEffect } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "./api";
import { ONBOARDING_KEY } from "./onboarding";
import type {
  Payment,
  PaymentMethod,
  ReservationDetail,
  ReservationListItem,
  ReservationNote,
  ReservationRoom,
  ReservationRoomStatus,
  TimelineStay,
} from "../types";

export interface ReservationFilters {
  status?: string;
  from?: string;
  to?: string;
}

export function useReservations(
  filters: ReservationFilters = {},
  enabled = true,
) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const qs = params.toString();

  return useQuery({
    enabled,
    queryKey: ["reservations", filters],
    queryFn: () =>
      api.get<ReservationListItem[]>(
        `/reservations${qs ? `?${qs}` : ""}`,
      ),
  });
}

// Per-room stays overlapping [from, to) — one row per lane segment for the
// timeline view. Keyed by the window so React Query caches each range and
// paging weeks is instant after the first fetch.
export function useTimeline(from: string, to: string) {
  return useQuery({
    queryKey: ["timeline", from, to],
    queryFn: () =>
      api.get<TimelineStay[]>(
        `/reservations/timeline?from=${from}&to=${to}`,
      ),
    enabled: !!from && !!to,
  });
}

// Fetch ranges the user is likely to page to next, so paging feels instant.
export function usePrefetchTimeline(ranges: { from: string; to: string }[]) {
  const qc = useQueryClient();
  const key = ranges.map((r) => `${r.from}:${r.to}`).join("|");
  useEffect(() => {
    for (const { from, to } of ranges) {
      void qc.prefetchQuery({
        queryKey: ["timeline", from, to],
        queryFn: () =>
          api.get<TimelineStay[]>(
            `/reservations/timeline?from=${from}&to=${to}`,
          ),
      });
    }
    // `key` stands in for `ranges`, which is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc, key]);
}

export interface CreateReservationRoom {
  roomId: string;
  ratePlanId?: string;
  rateCents: number;
  checkIn: string;
  checkOut: string;
}

export interface CreateReservationInput {
  guestId: string;
  rooms: CreateReservationRoom[];
  source?: string;
}

export function useCreateReservation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReservationInput) =>
      api.post<{ id: string }>("/reservations", input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ONBOARDING_KEY });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
    },
  });
}

export function useReservation(id: string | undefined) {
  return useQuery({
    queryKey: ["reservation", id],
    queryFn: () => api.get<ReservationDetail>(`/reservations/${id}`),
    enabled: !!id,
  });
}

export function useUpdateRoomStatus(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      roomId,
      status,
    }: {
      roomId: string;
      status: ReservationRoomStatus;
    }) =>
      api.patch<ReservationRoom>(`/reservation-rooms/${roomId}/status`, {
        status,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useUpdateRoomDetails(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      roomId,
      checkIn,
      checkOut,
      rateCents,
    }: {
      roomId: string;
      checkIn: string;
      checkOut: string;
      rateCents: number;
    }) =>
      api.patch<ReservationRoom>(`/reservation-rooms/${roomId}`, {
        checkIn,
        checkOut,
        rateCents,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useAddReservationRoom(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      roomId: string;
      ratePlanId?: string;
      rateCents: number;
      checkIn: string;
      checkOut: string;
    }) =>
      api.post<ReservationRoom>(`/reservations/${reservationId}/rooms`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useRemoveReservationRoom(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (roomId: string) =>
      api.del<void>(`/reservation-rooms/${roomId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["timeline"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// Payments recorded against a reservation — powers the booking-summary panel
// (total received / outstanding) in the reservation popup.
export function usePayments(reservationId: string | undefined) {
  return useQuery({
    queryKey: ["payments", reservationId],
    queryFn: () =>
      api.get<Payment[]>(`/payments?reservationId=${reservationId}`),
    enabled: !!reservationId,
  });
}

export interface CreatePaymentInput {
  amountCents: number;
  method: PaymentMethod;
  reference?: string;
}

export function useCreatePayment(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePaymentInput) =>
      api.post<Payment>("/payments", { reservationId, ...input }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

// Finance ledger: every payment for the hotel, joined to booking + guest.
export function useAllPayments() {
  return useQuery({
    queryKey: ["payments-ledger"],
    queryFn: () => api.get<Payment[]>("/payments"),
  });
}

export function useRefundPayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Payment>(`/payments/${id}/refund`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments-ledger"] });
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["reservation"] });
      qc.invalidateQueries({ queryKey: ["reservations"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useAddNote(reservationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      api.post<ReservationNote>(`/reservations/${reservationId}/notes`, {
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reservation", reservationId] });
    },
  });
}
