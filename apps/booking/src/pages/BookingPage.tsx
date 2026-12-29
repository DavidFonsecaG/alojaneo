import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Checkout, EMPTY_GUEST } from "../components/Checkout";
import { Confirmation, PaymentReturn } from "../components/Confirmation";
import { RoomCard, RoomCardSkeleton } from "../components/RoomCard";
import { SearchBar } from "../components/SearchBar";
import { Message, Shell } from "../components/Shell";
import { StaySummary } from "../components/StaySummary";
import { Button } from "../components/ui";
import { ApiError } from "../lib/api";
import {
  confirmPaymentRequest,
  depositCents,
  useAvailability,
  useHotel,
} from "../lib/booking";
import { hexToHslTriplet, readableForegroundTriplet } from "../lib/color";
import { scrollToStart, useReportHeight } from "../lib/embed";
import {
  formatMoney,
  formatShortDate,
  nights,
  plural,
} from "../lib/format";
import { searchFromUrl } from "../lib/search";
import { cn } from "../lib/utils";
import type {
  AvailabilityItem,
  AvailabilityRatePlan,
  BookingConfirmation,
  CartLine,
  SearchParams,
} from "../types";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

const now = new Date();
// Midnight today, the earliest day that can be booked.
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

export function BookingPage() {
  const { hotelSlug } = useParams<{ hotelSlug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  // ?embed=1 drops the page chrome so the engine sits inside a hotel's site.
  const embed = searchParams.get("embed") === "1";
  useReportHeight(embed);

  // `stay` is the search on screen; `draft` is what the guest is changing.
  const [stay, setStay] = useState<SearchParams>(() =>
    searchFromUrl(searchParams, today),
  );
  const [draft, setDraft] = useState(stay);
  const [formError, setFormError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [guest, setGuest] = useState(EMPTY_GUEST);
  const [booked, setBooked] = useState<{
    confirmation: BookingConfirmation;
    lines: CartLine[];
  } | null>(null);

  const hotel = useHotel(hotelSlug);
  const payReturn = searchParams.get("pay_return");
  const availability = useAvailability(hotelSlug, payReturn ? null : stay);
  const rooms = availability.data;

  // Checkout lives in the URL so the browser's Back returns to the rooms.
  const wantsCheckout = searchParams.get("step") === "checkout";
  const checkout = wantsCheckout && cart.length > 0;
  const leaveCheckout = () =>
    setSearchParams(
      (p) => {
        p.delete("step");
        return p;
      },
      { replace: true },
    );
  // The cart isn't kept over a reload, so an old checkout link shows the rooms.
  useEffect(() => {
    if (wantsCheckout && cart.length === 0) leaveCheckout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCheckout, cart.length]);

  // Start each step at its top, and come back to the same place in the list.
  const listScroll = useRef(0);
  const shownStep = booked ? "booked" : checkout ? "checkout" : "rooms";
  const previousStep = useRef(shownStep);
  useEffect(() => {
    if (previousStep.current === shownStep) return;
    previousStep.current = shownStep;
    if (shownStep === "rooms" && !embed) window.scrollTo(0, listScroll.current);
    else scrollToStart(embed);
  }, [shownStep, embed]);

  // New dates, or fresh numbers after someone else booked: keep the selected
  // rooms that are still free, at today's price, and say which ones went.
  useEffect(() => {
    if (!rooms || cart.length === 0) return;
    const { kept, dropped } = reconcile(cart, rooms);
    setCart(kept);
    if (dropped.length > 0) {
      setNotice(
        `No longer available, so we removed it from your stay: ${dropped.join(", ")}.`,
      );
    }
    // Only when the results change, not on every selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms]);

  // Return hop from a gateway's hosted checkout (?pay_return=<reservationId>):
  // confirm the payment and show the outcome.
  const [returnState, setReturnState] = useState<{
    status: "confirming" | "done" | "failed" | "unknown";
    bookingRef?: string;
    error?: string;
  }>({ status: "confirming" });
  useEffect(() => {
    if (!payReturn) return;
    let alive = true;
    confirmPaymentRequest(hotelSlug, {
      reservationId: payReturn,
      clientTxId:
        searchParams.get("clientTxId") ??
        searchParams.get("clientTransactionId") ??
        "",
      providerTxId: searchParams.get("id") ?? undefined,
    })
      .then((r) => {
        if (alive) setReturnState({ status: "done", bookingRef: r.bookingRef });
      })
      .catch((e) => {
        if (alive)
          setReturnState({
            // Only a 402 means it was declined. After anything else the guest
            // may have paid, so don't send them off to pay twice.
            status:
              e instanceof ApiError && e.status === 402 ? "failed" : "unknown",
            error:
              e instanceof ApiError && [402, 409, 503].includes(e.status)
                ? e.message
                : "Check your email for a confirmation, or contact the hotel before you pay again.",
          });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payReturn, hotelSlug]);

  // Apply the hotel's accent color onto the theme tokens the buttons use.
  const accent = hotel.data?.accentColor ?? null;
  useEffect(() => {
    if (!accent) return;
    const triplet = hexToHslTriplet(accent);
    if (!triplet) return;
    const root = document.documentElement;
    root.style.setProperty("--primary", triplet);
    root.style.setProperty(
      "--primary-foreground",
      readableForegroundTriplet(accent),
    );
    root.style.setProperty("--ring", triplet);
    return () => {
      root.style.removeProperty("--primary");
      root.style.removeProperty("--primary-foreground");
      root.style.removeProperty("--ring");
    };
  }, [accent]);

  const hotelName = hotel.data?.name;
  useEffect(() => {
    if (!hotelName) return;
    const before = document.title;
    document.title = `${hotelName} · Book your stay`;
    return () => {
      document.title = before;
    };
  }, [hotelName]);

  const stayNights = nights(stay.checkIn, stay.checkOut);
  const total = cart.reduce(
    (sum, l) => sum + l.ratePlan.baseRateCents * stayNights,
    0,
  );
  const currency = cart[0]?.ratePlan.currency ?? hotel.data?.currency ?? "USD";
  const payNow = depositCents(hotel.data?.deposit, total);

  function onSearch() {
    if (!draft.checkIn || !draft.checkOut) {
      setFormError("Pick a check-in and a check-out day.");
      return;
    }
    setFormError(null);
    setNotice(null);
    setStay(draft);
    // Searching again with the same dates checks for the latest rooms.
    if (JSON.stringify(draft) === JSON.stringify(stay)) availability.refetch();
    setSearchParams(
      (p) => {
        p.set("checkin", draft.checkIn);
        p.set("checkout", draft.checkOut);
        p.set("guests", String(draft.guests));
        return p;
      },
      { replace: true },
    );
  }

  function addLine(item: AvailabilityItem, ratePlan: AvailabilityRatePlan) {
    setNotice(null);
    setCart((prev) => [...prev, { key: uid(), item, ratePlan }]);
  }
  function removeOne(ratePlanId: string) {
    setCart((prev) => {
      const last = prev.map((l) => l.ratePlan.id).lastIndexOf(ratePlanId);
      return prev.filter((_, i) => i !== last);
    });
  }

  function goToCheckout() {
    listScroll.current = window.scrollY;
    setNotice(null);
    setSearchParams((p) => {
      p.set("step", "checkout");
      return p;
    });
  }

  const refreshRooms = () =>
    queryClient.invalidateQueries({ queryKey: ["availability", hotelSlug] });

  if (hotel.isPending) {
    return (
      <Shell hotel={undefined} embed={embed} compact>
        <span role="status" className="sr-only">
          Loading
        </span>
      </Shell>
    );
  }

  if (hotel.isError) {
    const missing =
      hotel.error instanceof ApiError && hotel.error.status === 404;
    return (
      <Shell hotel={undefined} embed={embed} compact>
        {missing ? (
          <Message title="We can't find this hotel">
            Check that the link is complete, or ask the hotel to send it again.
          </Message>
        ) : (
          <Message
            title="This page didn't load"
            action={
              <Button type="button" onClick={() => hotel.refetch()}>
                Try again
              </Button>
            }
          >
            Check your connection and try again.
          </Message>
        )}
      </Shell>
    );
  }

  if (payReturn) {
    return (
      <Shell hotel={hotel.data} embed={embed} compact>
        <PaymentReturn
          {...returnState}
          onHome={() => {
            window.location.href = `/${hotelSlug ?? ""}${embed ? "?embed=1" : ""}`;
          }}
        />
      </Shell>
    );
  }

  if (booked) {
    return (
      <Shell hotel={hotel.data} embed={embed} compact>
        <Confirmation
          confirmation={booked.confirmation}
          lines={booked.lines}
          onReset={() => {
            listScroll.current = 0;
            setBooked(null);
          }}
        />
      </Shell>
    );
  }

  if (checkout) {
    return (
      <Shell hotel={hotel.data} embed={embed} compact>
        <Checkout
          hotelSlug={hotelSlug}
          stay={stay}
          nights={stayNights}
          lines={cart}
          total={total}
          payNow={payNow}
          currency={currency}
          payment={hotel.data.payment}
          guest={guest}
          onGuest={setGuest}
          onBack={leaveCheckout}
          onRoomTaken={() => {
            listScroll.current = 0;
            setNotice(
              "Someone just booked one of your rooms. Check what's still free and continue.",
            );
            refreshRooms();
            leaveCheckout();
          }}
          onConfirmed={(c) => {
            // A gateway with its own payment page sends us its address.
            if (c.redirectUrl) {
              window.location.href = c.redirectUrl;
              return;
            }
            setBooked({ confirmation: c, lines: cart });
            setCart([]);
            refreshRooms();
          }}
        />
      </Shell>
    );
  }

  const canContinue = cart.length > 0 && !!rooms && !availability.isFetching;
  const showBar = !embed && cart.length > 0;

  return (
    <Shell hotel={hotel.data} embed={embed}>
      <SearchBar
        checkIn={draft.checkIn}
        checkOut={draft.checkOut}
        guests={draft.guests}
        minDate={today}
        error={formError}
        busy={availability.isFetching}
        onDates={(checkIn, checkOut) => {
          setFormError(null);
          setDraft((d) => ({ ...d, checkIn, checkOut }));
        }}
        onGuests={(guests) => setDraft((d) => ({ ...d, guests }))}
        onSubmit={onSearch}
      />

      <div
        className={cn(
          "mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start",
          // Room for the bar pinned to the bottom of phones.
          showBar && "pb-24 lg:pb-0",
        )}
      >
        <div className="min-w-0">
          {notice && (
            <p
              role="status"
              className="mb-4 rounded-2xl bg-amber-100 px-4 py-3 text-sm text-amber-950"
            >
              {notice}
            </p>
          )}
          {rooms && rooms.length > 0 && (
            <h2 className="mb-3 text-lg font-semibold tracking-tight">
              Rooms for {formatShortDate(stay.checkIn)} –{" "}
              {formatShortDate(stay.checkOut)}
            </h2>
          )}
          <div className="space-y-4" aria-busy={availability.isFetching}>
            {availability.isPending ? (
              <>
                <RoomCardSkeleton />
                <RoomCardSkeleton />
                <RoomCardSkeleton />
              </>
            ) : !rooms ? (
              <Message
                title="We couldn't load the rooms"
                action={
                  <Button type="button" onClick={() => availability.refetch()}>
                    Try again
                  </Button>
                }
              >
                Check your connection and try again.
              </Message>
            ) : rooms.length === 0 ? (
              <Message title="No rooms for these dates">
                Nothing is free for {plural(stay.guests, "guest")} from{" "}
                {formatShortDate(stay.checkIn)} to{" "}
                {formatShortDate(stay.checkOut)}. Try other dates
                {stay.guests > 1 &&
                  ", or search for fewer guests and book more than one room"}
                .
              </Message>
            ) : (
              byPrice(rooms).map((item) => (
                <RoomCard
                  key={item.roomType.id}
                  item={item}
                  nights={stayNights}
                  lines={cart.filter(
                    (l) => l.item.roomType.id === item.roomType.id,
                  )}
                  photoColumn={rooms.some((r) => r.roomType.photos.length > 0)}
                  embed={embed}
                  onAdd={(rp) => addLine(item, rp)}
                  onRemoveOne={(rp) => removeOne(rp.id)}
                  onContinue={goToCheckout}
                />
              ))
            )}
          </div>
        </div>

        <aside
          className={cn("lg:sticky lg:top-5", !embed && "hidden lg:block")}
        >
          <StaySummary
            stay={stay}
            nights={stayNights}
            lines={cart}
            total={total}
            payNow={payNow}
            currency={currency}
          >
            {cart.length > 0 && (
              <Button
                type="button"
                className="mt-5 h-12 w-full text-base"
                disabled={!canContinue}
                onClick={goToCheckout}
              >
                Continue
              </Button>
            )}
          </StaySummary>
        </aside>
      </div>

      {showBar && (
        <div className="animate-slide-up-in fixed inset-x-0 bottom-0 z-40 bg-card px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_20px_rgb(16_24_40/0.12)] lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
            <p className="min-w-0 leading-tight">
              <span className="block text-lg font-semibold tabular-nums">
                {formatMoney(total, currency)}
              </span>
              <span className="text-sm text-muted-foreground">
                {plural(cart.length, "room")} · {plural(stayNights, "night")}
              </span>
            </p>
            <Button
              type="button"
              className="h-12 px-8 text-base"
              disabled={!canContinue}
              onClick={goToCheckout}
            >
              Continue
            </Button>
          </div>
        </div>
      )}
    </Shell>
  );
}

// Cheapest first; rooms that can't be booked online go last.
function byPrice(items: AvailabilityItem[]): AvailabilityItem[] {
  const from = (i: AvailabilityItem) =>
    Math.min(...i.ratePlans.map((r) => r.baseRateCents)); // Infinity if none
  return [...items].sort((a, b) => {
    const [x, y] = [from(a), from(b)];
    return x === y ? 0 : x - y;
  });
}

// Match the cart against fresh results: same room type and rate, up to the
// number still free.
function reconcile(cart: CartLine[], items: AvailabilityItem[]) {
  const used = new Map<string, number>();
  const kept: CartLine[] = [];
  const dropped: string[] = [];
  for (const line of cart) {
    const id = line.item.roomType.id;
    const item = items.find((i) => i.roomType.id === id);
    const ratePlan = item?.ratePlans.find((r) => r.id === line.ratePlan.id);
    const count = used.get(id) ?? 0;
    if (item && ratePlan && count < item.availableCount) {
      used.set(id, count + 1);
      kept.push({ ...line, item, ratePlan });
    } else {
      dropped.push(line.item.roomType.name);
    }
  }
  return { kept, dropped };
}
