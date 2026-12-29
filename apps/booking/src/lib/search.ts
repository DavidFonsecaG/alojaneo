import { toApiDate } from "./format";
import type { SearchParams } from "../types";

export const MAX_GUESTS = 10;

const isDate = (v: string | null): v is string =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

// The search a link asks for (?checkin=&checkout=&guests=). Anything missing,
// malformed or already past falls back to tonight for two, so an old link on a
// hotel's site still opens on rooms the guest can book.
export function searchFromUrl(params: URLSearchParams, today: Date): SearchParams {
  const day = (offset: number) =>
    toApiDate(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset),
    );
  const asked = Math.floor(Number(params.get("guests")));
  const guests = asked >= 1 ? Math.min(asked, MAX_GUESTS) : 2;

  const checkIn = params.get("checkin");
  const checkOut = params.get("checkout");
  if (isDate(checkIn) && isDate(checkOut) && checkIn >= day(0) && checkOut > checkIn) {
    return { checkIn, checkOut, guests };
  }
  return { checkIn: day(0), checkOut: day(1), guests };
}
