import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  PartyPopper,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "./ui/button";
import { cn } from "../lib/utils";
import {
  useHotelPaymentSettings,
  useMe,
  useRatePlans,
  useRooms,
  useRoomTypes,
} from "../lib/setup";

const BOOKING_URL =
  import.meta.env.VITE_BOOKING_URL || "https://book.alojaneo.com";
const KEY = "alojaneo.onboarding.dismissed";

interface Step {
  id: string;
  title: string;
  description: string;
  done: boolean;
  to: string;
  cta: string;
}

// A friendly, self-dismissing setup checklist for new hotels. Each step is
// "done" when the underlying data exists, so it reflects real progress and
// disappears on its own once the hotel is ready (and the owner dismisses it).
export function GettingStarted() {
  const roomTypes = useRoomTypes();
  const rooms = useRooms();
  const ratePlans = useRatePlans();
  const payments = useHotelPaymentSettings();
  const me = useMe();

  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  const [copied, setCopied] = useState(false);

  // Don't flash an empty checklist while the first load is in flight.
  const loading =
    roomTypes.isLoading || rooms.isLoading || ratePlans.isLoading;
  // A failed load isn't an unfinished step, so don't show it as one.
  const failed = [roomTypes, rooms, ratePlans].some((q) => q.isError && !q.data);
  if (dismissed || loading || failed) return null;

  const hasRoomTypes = (roomTypes.data?.length ?? 0) > 0;
  const hasRooms = (rooms.data?.length ?? 0) > 0;
  const hasRates = (ratePlans.data?.length ?? 0) > 0;
  const hasPayments = payments.data?.enabled ?? false;

  const steps: Step[] = [
    {
      id: "types",
      title: "Create your room types",
      description: "The kinds of rooms you offer (e.g. Standard, Suite).",
      done: hasRoomTypes,
      to: "/settings#rooms",
      cta: "Add room types",
    },
    {
      id: "rooms",
      title: "Add your rooms",
      description: "The individual rooms guests can book.",
      done: hasRooms,
      to: "/settings#rooms",
      cta: "Add rooms",
    },
    {
      id: "rates",
      title: "Set your rates",
      description: "Create a rate plan so your rooms have a price.",
      done: hasRates,
      to: "/settings#rates",
      cta: "Set rates",
    },
    {
      id: "payments",
      title: "Connect payments (optional)",
      description: "Take deposits online with Kushki or Payphone.",
      done: hasPayments,
      to: "/settings#payments",
      cta: "Set up",
    },
  ];

  const core = steps.slice(0, 3);
  const coreDone = core.every((s) => s.done);
  const doneCount = steps.filter((s) => s.done).length;

  const slug = me.data?.hotelSlug;
  const bookingLink = slug ? `${BOOKING_URL}/${slug}` : null;

  function dismiss() {
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
    setDismissed(true);
  }

  return (
    <div className="animate-fade-in rounded-3xl bg-card p-5 shadow-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {coreDone ? (
              <>
                <PartyPopper className="h-5 w-5 text-emerald-600" />
                You&apos;re ready to take bookings
              </>
            ) : (
              "Finish setting up your hotel"
            )}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {coreDone
              ? "Your booking page is live — share it with guests."
              : `${doneCount} of ${steps.length} done. A few quick steps and you're live.`}
          </p>
        </div>
        {coreDone && (
          <button
            type="button"
            aria-label="Dismiss setup guide"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent"
            onClick={dismiss}
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <ol className="mt-4 space-y-2">
        {steps.map((s, i) => (
          <li
            key={s.id}
            className={cn(
              "flex items-center gap-3 rounded-2xl border p-3",
              s.done ? "border-emerald-200 bg-emerald-50/50" : "border-border",
            )}
          >
            <span
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                s.done
                  ? "bg-emerald-600 text-white"
                  : "bg-muted text-muted-foreground",
              )}
            >
              {s.done ? <Check className="h-4 w-4" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{s.title}</div>
              <div className="truncate text-xs text-muted-foreground">
                {s.description}
              </div>
            </div>
            {!s.done && (
              <Link
                to={s.to}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                {s.cta}
                <ChevronRight className="h-4 w-4" />
              </Link>
            )}
          </li>
        ))}
      </ol>

      {coreDone && bookingLink && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-muted/50 p-3">
          <span className="text-sm text-muted-foreground">
            Your booking page:
          </span>
          <a
            href={bookingLink}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 truncate font-mono text-sm text-primary hover:underline"
          >
            {bookingLink}
          </a>
          <div className="ml-auto flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard?.writeText(bookingLink);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Copy className="h-4 w-4" />
              {copied ? "Copied" : "Copy link"}
            </Button>
            <a
              href={bookingLink}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonVariants({ size: "sm" }))}
            >
              Open
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
