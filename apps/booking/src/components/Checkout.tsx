import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { Button, Input, Spinner } from "./ui";
import { StaySummary } from "./StaySummary";
import { ApiError } from "../lib/api";
import { useCreateBooking } from "../lib/booking";
import { formatMoney } from "../lib/format";
import { tokenizeCard } from "../lib/kushki";
import type {
  BookingConfirmation,
  CartLine,
  HotelInfo,
  SearchParams,
} from "../types";

export interface GuestDetails {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export const EMPTY_GUEST: GuestDetails = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
};

type FieldName =
  | keyof GuestDetails
  | "cardName"
  | "cardNumber"
  | "cardExpiry"
  | "cardCvc";
type Errors = Partial<Record<FieldName, string>>;

// Order on screen, to move to the first one that needs attention.
const FIELDS: FieldName[] = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "cardName",
  "cardNumber",
  "cardExpiry",
  "cardCvc",
];

export function Checkout({
  hotelSlug,
  stay,
  nights,
  lines,
  total,
  payNow,
  currency,
  payment,
  guest,
  onGuest,
  onBack,
  onRoomTaken,
  onConfirmed,
}: {
  hotelSlug: string | undefined;
  stay: SearchParams;
  nights: number;
  lines: CartLine[];
  total: number;
  payNow: number;
  currency: string;
  payment: HotelInfo["payment"] | undefined;
  // Kept by the page, so going back to the rooms doesn't lose what was typed.
  guest: GuestDetails;
  onGuest: (g: GuestDetails) => void;
  onBack: () => void;
  onRoomTaken: () => void;
  onConfirmed: (c: BookingConfirmation) => void;
}) {
  const create = useCreateBooking(hotelSlug);
  const formRef = useRef<HTMLFormElement>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [tokenizing, setTokenizing] = useState(false);
  const [card, setCard] = useState({ name: "", number: "", exp: "", cvc: "" });

  // Collect a card only when the hotel's gateway needs a token and there's
  // something to charge now.
  const needsCard = !!payment?.tokenRequired && payNow > 0;
  const busy = create.isPending || tokenizing;

  function validate(): Errors {
    const e: Errors = {};
    if (!guest.firstName.trim()) e.firstName = "Enter your first name.";
    if (!guest.lastName.trim()) e.lastName = "Enter your last name.";
    if (!/^\S+@\S+\.\S+$/.test(guest.email.trim()))
      e.email = "Enter an email like name@example.com.";
    if (needsCard) {
      if (!card.name.trim()) e.cardName = "Enter the name on the card.";
      if (card.number.replace(/\D/g, "").length < 12)
        e.cardNumber = "Enter the full card number.";
      if (!/^(0[1-9]|1[0-2]) \/ \d{2}$/.test(card.exp))
        e.cardExpiry = "Use month and year, like 04 / 28.";
      if (card.cvc.length < 3) e.cardCvc = "Enter the 3 or 4 digits.";
    }
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setFailure(null);
    const found = validate();
    setErrors(found);
    const first = FIELDS.find((f) => found[f]);
    if (first) {
      formRef.current
        ?.querySelector<HTMLInputElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }

    // Tokenise the card client-side (the number never reaches our server).
    let paymentToken: string | undefined;
    if (needsCard) {
      const [expiryMonth, expiryYear] = card.exp.split(" / ");
      try {
        setTokenizing(true);
        paymentToken = await tokenizeCard({
          publicKey: payment!.publicKey ?? "",
          amountCents: payNow,
          currency,
          test: payment!.test,
          card: {
            name: card.name,
            number: card.number.replace(/\D/g, ""),
            expiryMonth,
            expiryYear,
            cvc: card.cvc,
          },
        });
      } catch (err) {
        setFailure(
          err instanceof Error ? err.message : "Your card couldn't be processed.",
        );
        return;
      } finally {
        setTokenizing(false);
      }
    }

    create.mutate(
      {
        guest: {
          firstName: guest.firstName.trim(),
          lastName: guest.lastName.trim(),
          email: guest.email.trim(),
          phone: guest.phone.trim() || undefined,
        },
        rooms: lines.map((l) => ({
          roomTypeId: l.item.roomType.id,
          ratePlanId: l.ratePlan.id,
        })),
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        paymentToken,
      },
      {
        onSuccess: onConfirmed,
        onError: (err) => {
          const status = err instanceof ApiError ? err.status : 0;
          if (status === 409) onRoomTaken();
          // Declined payments come with the gateway's own reason.
          else if (status === 402) setFailure(err.message);
          else if (status === 429)
            setFailure("Too many attempts. Wait a minute and try again.");
          else if (status === 0)
            setFailure(
              "The connection dropped, so we can't tell if your booking went through. Check your email for a confirmation before you try again.",
            );
          else
            setFailure(
              "We couldn't complete your booking. Try again in a moment. If it keeps happening, contact the hotel.",
            );
        },
      },
    );
  }

  const field = (
    name: FieldName,
    label: string,
    value: string,
    onChange: (v: string) => void,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <FormField name={name} label={label} error={errors[name]}>
      <Input
        id={name}
        name={name}
        value={value}
        aria-invalid={!!errors[name] || undefined}
        aria-describedby={errors[name] ? `${name}-error` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          if (errors[name]) setErrors((x) => ({ ...x, [name]: undefined }));
        }}
        {...props}
      />
    </FormField>
  );

  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="-ml-3 inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-sm font-medium hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="size-4" />
        Back to rooms
      </button>

      <div className="mt-2 grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        {/* Phones read the summary first, then fill in the form. */}
        <div className="lg:order-2 lg:sticky lg:top-5">
          <StaySummary
            stay={stay}
            nights={nights}
            lines={lines}
            total={total}
            payNow={payNow}
            currency={currency}
          />
        </div>

        <form
          ref={formRef}
          onSubmit={submit}
          noValidate
          className="rounded-3xl bg-card p-5 shadow-panel sm:p-7"
        >
          <h1 className="text-2xl font-semibold tracking-tight">Your details</h1>
          <div className="mt-5 grid gap-x-4 gap-y-5 sm:grid-cols-2">
            {field(
              "firstName",
              "First name",
              guest.firstName,
              (firstName) => onGuest({ ...guest, firstName }),
              { autoComplete: "given-name" },
            )}
            {field(
              "lastName",
              "Last name",
              guest.lastName,
              (lastName) => onGuest({ ...guest, lastName }),
              { autoComplete: "family-name" },
            )}
            {field(
              "email",
              "Email",
              guest.email,
              (email) => onGuest({ ...guest, email }),
              { type: "email", autoComplete: "email" },
            )}
            {field(
              "phone",
              "Phone (optional)",
              guest.phone,
              (phone) => onGuest({ ...guest, phone }),
              { type: "tel", autoComplete: "tel" },
            )}
          </div>

          {needsCard && (
            <>
              <h2 className="mt-8 text-lg font-semibold tracking-tight">
                Card details
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5">
                <div className="col-span-2">
                  {field(
                    "cardName",
                    "Name on card",
                    card.name,
                    (name) => setCard((c) => ({ ...c, name })),
                    { autoComplete: "cc-name" },
                  )}
                </div>
                <div className="col-span-2">
                  {field(
                    "cardNumber",
                    "Card number",
                    card.number,
                    (v) => setCard((c) => ({ ...c, number: groupDigits(v) })),
                    { inputMode: "numeric", autoComplete: "cc-number" },
                  )}
                </div>
                {field(
                  "cardExpiry",
                  "Expiry",
                  card.exp,
                  (v) => setCard((c) => ({ ...c, exp: formatExpiry(v, c.exp) })),
                  {
                    inputMode: "numeric",
                    autoComplete: "cc-exp",
                    placeholder: "MM / YY",
                  },
                )}
                {field(
                  "cardCvc",
                  "Security code",
                  card.cvc,
                  (v) =>
                    setCard((c) => ({
                      ...c,
                      cvc: v.replace(/\D/g, "").slice(0, 4),
                    })),
                  { inputMode: "numeric", autoComplete: "cc-csc" },
                )}
              </div>
            </>
          )}

          <Failure message={failure} />

          <Button
            type="submit"
            className="mt-7 h-14 w-full px-8 text-base sm:w-auto"
            disabled={busy}
          >
            {busy && <Spinner />}
            {tokenizing
              ? "Checking your card"
              : create.isPending
                ? "Booking your stay"
                : payNow > 0
                  ? `Pay ${formatMoney(payNow, currency)} and book`
                  : "Confirm booking"}
          </Button>
          <p className="mt-3 flex items-start gap-1.5 text-sm text-muted-foreground">
            {needsCard && <Lock className="mt-0.5 size-3.5 shrink-0" />}
            {needsCard
              ? "Your card goes straight to the payment company. The hotel never sees the number."
              : payNow > 0
                ? payNow < total
                  ? `You pay the other ${formatMoney(total - payNow, currency)} at the hotel.`
                  : "This covers your whole stay."
                : "Nothing to pay now. You pay at the hotel."}
          </p>
        </form>
      </div>
    </div>
  );
}

// "4111 1111 1111 1111" while typing, and when a browser fills it in.
function groupDigits(value: string): string {
  return value
    .replace(/\D/g, "")
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");
}

// "0428", "4/28" and "04/2028" all become "04 / 28".
function formatExpiry(value: string, previous: string): string {
  const parts = value.split("/").map((p) => p.replace(/\D/g, ""));
  // Deleting back over the slash: leave just the month.
  if (value.length < previous.length && !parts[1]) return parts[0].slice(0, 2);
  let month = parts[0];
  let year = parts.slice(1).join("");
  if (parts.length === 1) {
    if (/^[2-9]/.test(month)) month = `0${month}`;
    year = month.slice(2);
    month = month.slice(0, 2);
  } else if (month.length === 1) {
    month = `0${month}`;
  }
  if (year.length === 4) year = year.slice(2);
  if (parts.length === 1 && month.length < 2) return month;
  return `${month} / ${year.slice(0, 4)}`;
}

function FormField({
  name,
  label,
  error,
  children,
}: {
  name: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${name}-error`} className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

// Said out loud and scrolled to: on a phone it can appear off screen.
function Failure({ message }: { message: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) ref.current?.scrollIntoView({ block: "nearest" });
  }, [message]);
  if (!message) return null;
  return (
    <p
      ref={ref}
      role="alert"
      className="mt-6 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
    >
      {message}
    </p>
  );
}
