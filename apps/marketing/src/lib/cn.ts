import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Where the CTAs point. Overridable at build time, with sensible production
// defaults so the page works without any env.
export const APP_URL = import.meta.env.VITE_APP_URL ?? "https://app.alojaneo.com";
export const BOOKING_URL =
  import.meta.env.VITE_BOOKING_URL ?? "https://book.alojaneo.com";
export const DEMO_URL = `${BOOKING_URL}/hotel-demo`;
