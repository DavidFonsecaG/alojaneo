import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import type {
  AuditEvent,
  HotelMember,
  HotelStatus,
  PlatformHotel,
  PlatformHotelDetail,
  PlatformSettings,
} from "../types";

export function useHotels() {
  return useQuery({
    queryKey: ["hotels"],
    queryFn: () => api.get<PlatformHotel[]>("/platform/hotels"),
  });
}

export function useHotel(id: string | undefined) {
  return useQuery({
    queryKey: ["hotel", id],
    queryFn: () => api.get<PlatformHotelDetail>(`/platform/hotels/${id}`),
    enabled: !!id,
  });
}

export interface CreateHotelInput {
  name: string;
  slug: string;
  adminEmail: string;
  adminPassword: string;
}

export function useCreateHotel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateHotelInput) =>
      api.post<PlatformHotel>("/platform/hotels", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hotels"] }),
  });
}

export function useDeleteHotel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/platform/hotels/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hotels"] }),
  });
}

export interface UpdateHotelInput {
  name?: string;
  slug?: string;
  currency?: string;
  depositPolicyType?: "full" | "percentage" | "none";
  depositPercentage?: number | null;
  status?: HotelStatus;
}

export function useUpdateHotel(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateHotelInput) =>
      api.patch<PlatformHotel>(`/platform/hotels/${id}`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hotel", id] });
      qc.invalidateQueries({ queryKey: ["hotels"] });
    },
  });
}

export interface AddUserInput {
  email: string;
  password: string;
  role?: "admin" | "general";
}

export function useAddHotelUser(hotelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: AddUserInput) =>
      api.post<HotelMember>(`/platform/hotels/${hotelId}/users`, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hotel", hotelId] }),
  });
}

export function useResetHotelUser(hotelId: string) {
  return useMutation({
    mutationFn: (userId: string) =>
      api.post<{ ok: boolean; email: string }>(
        `/platform/hotels/${hotelId}/users/${userId}/reset-password`,
      ),
  });
}

export function usePlatformSettings() {
  return useQuery({
    queryKey: ["platform-settings"],
    queryFn: () => api.get<PlatformSettings>("/platform/settings"),
  });
}

export interface UpdateSettingsInput {
  signupsOpen?: boolean;
  defaultCurrency?: string;
  announcement?: string | null;
}

export function useUpdatePlatformSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateSettingsInput) =>
      api.patch<PlatformSettings>("/platform/settings", input),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["platform-settings"] }),
  });
}

export function useAuditEvents() {
  return useQuery({
    queryKey: ["audit"],
    queryFn: () => api.get<AuditEvent[]>("/platform/audit?limit=100"),
  });
}
