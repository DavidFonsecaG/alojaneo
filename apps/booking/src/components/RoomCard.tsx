import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BedDouble, Minus, Plus, X } from "lucide-react";
import { Button } from "./ui";
import { Gallery } from "./Gallery";
import { amenityLabel } from "../lib/amenities";
import { formatMoney, plural } from "../lib/format";
import { cn } from "../lib/utils";
import type {
  AvailabilityItem,
  AvailabilityRatePlan,
  CartLine,
} from "../types";

const AMENITIES_SHOWN = 4;

// Rate plans store a free-text cancellation policy; tidy the common "free"
// value, leave anything else as the hotel wrote it.
export function cancellationLabel(policy: string): string {
  return /^free$/i.test(policy.trim()) ? "Free cancellation" : policy;
}

export function RoomCard({
  item,
  nights,
  lines,
  photoColumn,
  embed,
  onAdd,
  onRemoveOne,
  onContinue,
}: {
  item: AvailabilityItem;
  nights: number;
  lines: CartLine[]; // this room type's lines in the cart
  // Keep the photo column when other rooms in the list have photos, so names
  // and prices line up.
  photoColumn: boolean;
  embed: boolean;
  onAdd: (ratePlan: AvailabilityRatePlan) => void;
  onRemoveOne: (ratePlan: AvailabilityRatePlan) => void;
  onContinue: () => void;
}) {
  const { roomType, availableCount, ratePlans } = item;
  const { photos, amenities, description } = roomType;
  const remaining = availableCount - lines.length;
  const cardRef = useRef<HTMLElement>(null);
  const [details, setDetails] = useState<{ top: number } | null>(null);
  const hasDetails =
    photos.length > 0 || !!description || amenities.length > AMENITIES_SHOWN;

  return (
    <article
      ref={cardRef}
      className={cn(
        "animate-rise-in overflow-hidden rounded-3xl bg-card shadow-panel",
        photoColumn && "sm:grid sm:grid-cols-[15rem_minmax(0,1fr)]",
      )}
    >
      {photos.length > 0 ? (
        <Gallery
          photos={photos}
          alt={roomType.name}
          className="h-52 sm:h-auto sm:min-h-[13rem]"
        />
      ) : (
        photoColumn && (
          <div className="hidden items-center justify-center bg-muted text-muted-foreground/50 sm:flex">
            <BedDouble className="size-8" strokeWidth={1.5} />
          </div>
        )
      )}

      <div className="min-w-0 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-lg font-semibold leading-snug tracking-tight">
              {roomType.name}
            </h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Sleeps {roomType.maxOccupancy}
              {availableCount <= 2 && (
                <span className="font-medium text-amber-700">
                  {" "}
                  · Only {availableCount} left
                </span>
              )}
            </p>
          </div>
          {hasDetails && (
            <button
              type="button"
              onClick={() =>
                setDetails({
                  top: cardRef.current?.getBoundingClientRect().top ?? 0,
                })
              }
              aria-label={`Details of ${roomType.name}`}
              className="-mr-2 -mt-1.5 shrink-0 rounded-full px-3 py-2 text-sm font-medium underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Details
            </button>
          )}
        </div>

        {description && (
          <p className="mt-2 line-clamp-2 max-w-prose text-sm">{description}</p>
        )}
        {amenities.length > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            {amenities.slice(0, AMENITIES_SHOWN).map(amenityLabel).join(" · ")}
            {amenities.length > AMENITIES_SHOWN &&
              ` · ${amenities.length - AMENITIES_SHOWN} more`}
          </p>
        )}

        <div className="mt-4 divide-y divide-border border-t border-border">
          {ratePlans.length === 0 ? (
            <p className="pt-4 text-sm text-muted-foreground">
              This room can't be booked online for these dates. Please contact
              the hotel.
            </p>
          ) : (
            ratePlans.map((rp) => {
              const qty = lines.filter((l) => l.ratePlan.id === rp.id).length;
              return (
                <div
                  key={rp.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-base font-semibold tabular-nums">
                      {formatMoney(rp.baseRateCents, rp.currency)}
                      <span className="text-sm font-normal text-muted-foreground">
                        {" "}
                        per night
                      </span>
                    </p>
                    {nights > 1 && (
                      <p className="text-sm tabular-nums text-muted-foreground">
                        {formatMoney(rp.baseRateCents * nights, rp.currency)} for{" "}
                        {nights} nights
                      </p>
                    )}
                    <p className="mt-0.5 break-words text-sm text-muted-foreground">
                      {rp.name}
                      {rp.cancellationPolicy &&
                        ` · ${cancellationLabel(rp.cancellationPolicy)}`}
                    </p>
                  </div>

                  {qty > 0 ? (
                    <div
                      role="group"
                      aria-label={`${roomType.name}, ${rp.name}: rooms`}
                      className="flex items-center rounded-full bg-primary/10"
                    >
                      <StepButton
                        label="Remove one room"
                        onClick={() => onRemoveOne(rp)}
                      >
                        <Minus className="size-4" />
                      </StepButton>
                      <span
                        aria-live="polite"
                        className="min-w-[4.5rem] text-center text-sm font-semibold tabular-nums"
                      >
                        {plural(qty, "room")}
                      </span>
                      <StepButton
                        label="Add one room"
                        disabled={remaining <= 0}
                        onClick={() => onAdd(rp)}
                      >
                        <Plus className="size-4" />
                      </StepButton>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      className="h-11 px-6"
                      disabled={remaining <= 0}
                      aria-label={`Select ${roomType.name}, ${rp.name}`}
                      onClick={() => onAdd(rp)}
                    >
                      Select
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Inside another site there is no bar pinned to the bottom of the
            screen, so on narrow frames the way forward sits right here. */}
        {embed && lines.length > 0 && (
          <Button
            type="button"
            className="mt-4 h-12 w-full text-base lg:hidden"
            onClick={onContinue}
          >
            Continue
          </Button>
        )}
      </div>

      {details && (
        <RoomDetails
          roomType={roomType}
          top={embed ? details.top : undefined}
          onClose={() => setDetails(null)}
        />
      )}
    </article>
  );
}

function StepButton({
  label,
  children,
  ...props
}: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex size-11 items-center justify-center rounded-full transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
      {...props}
    >
      {children}
    </button>
  );
}

// Everything about a room: larger photos, the whole description and every
// amenity. A sheet from the bottom on phones, a centered dialog elsewhere.
function RoomDetails({
  roomType,
  top,
  onClose,
}: {
  roomType: AvailabilityItem["roomType"];
  // Embedded, the frame can be taller than the screen, so "centered" may be out
  // of sight. Open level with the room instead.
  top?: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    if (top !== undefined) {
      const lowest = window.innerHeight - dialog.offsetHeight - 16;
      dialog.style.margin = `${Math.max(16, Math.min(top, lowest))}px auto auto`;
    }
  }, [top]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={roomType.name}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-rise-in mx-auto mb-0 mt-auto max-h-[min(90dvh,46rem)] w-full max-w-full overflow-hidden rounded-t-3xl bg-card p-0 text-foreground shadow-pop backdrop:bg-black/50 sm:my-auto sm:w-[calc(100%-2rem)] sm:max-w-2xl sm:rounded-3xl"
    >
      {/* First, so it takes the focus when the dialog opens. */}
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute right-3 top-3 z-10 flex size-10 items-center justify-center rounded-full bg-card shadow-sm ring-1 ring-black/5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-5" />
      </button>
      <div className="max-h-[min(90dvh,46rem)] overflow-y-auto overscroll-contain">
        {roomType.photos.length > 0 && (
          <Gallery
            photos={roomType.photos}
            alt={roomType.name}
            className="h-64 sm:h-96"
          />
        )}
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6">
          <h2 className="break-words pr-10 text-xl font-semibold tracking-tight">
            {roomType.name}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Sleeps {roomType.maxOccupancy}
          </p>
          {roomType.description && (
            <p className="mt-4 max-w-prose whitespace-pre-line break-words text-[15px] leading-relaxed">
              {roomType.description}
            </p>
          )}
          {roomType.amenities.length > 0 && (
            <>
              <h3 className="mt-6 text-sm font-semibold">In the room</h3>
              <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[15px] sm:grid-cols-3">
                {roomType.amenities.map((a) => (
                  <li key={a}>{amenityLabel(a)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

export function RoomCardSkeleton() {
  return (
    <div className="animate-pulse rounded-3xl bg-card p-5 shadow-panel" aria-hidden>
      <div className="h-5 w-48 max-w-full rounded-md bg-muted" />
      <div className="mt-2.5 h-4 w-24 rounded-md bg-muted" />
      <div className="mt-5 flex items-center justify-between border-t border-border pt-4">
        <div className="h-5 w-28 rounded-md bg-muted" />
        <div className="h-11 w-24 rounded-full bg-muted" />
      </div>
    </div>
  );
}
