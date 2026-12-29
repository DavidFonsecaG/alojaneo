import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Plus, Search, Tags, Trash2 } from "lucide-react";
import { LoadError, StaleNotice } from "../components/States";
import { Button, buttonVariants } from "../components/ui/button";
import { ConfirmDialog, Dialog } from "../components/ui/dialog";
import { Checkbox, Field } from "../components/ui/field";
import { Input, Select } from "../components/ui/input";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import {
  useCreateRatePlan,
  useDeleteRatePlan,
  useRatePlans,
  useRoomTypes,
  useUpdateRatePlan,
} from "../lib/setup";
import {
  centsToInput,
  formatDate,
  formatMoney,
  inputToCents,
  toApiDate,
  toDateInput,
} from "../lib/format";
import { cn } from "../lib/utils";
import type { RatePlan, RoomType } from "../types";

const COLUMNS =
  "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_9rem_7rem] lg:gap-4";

// Everything that limits when a rate applies, in one line.
function conditionsOf(p: RatePlan): string {
  const parts: string[] = [];
  if (p.cancellation_policy) {
    const text = p.cancellation_policy.replace(/_/g, " ");
    parts.push(`Cancellation: ${text}`);
  }
  const { min_stay: min, max_stay: max } = p;
  if (min && max) {
    parts.push(min === max ? `${min}-night stays` : `${min} to ${max} nights`);
  } else if (min && min > 1) {
    parts.push(`${min} nights or more`);
  } else if (max) {
    parts.push(`Up to ${max} night${max === 1 ? "" : "s"}`);
  }
  if (p.valid_from && p.valid_to) {
    parts.push(`${formatDate(p.valid_from)} to ${formatDate(p.valid_to)}`);
  } else if (p.valid_from) {
    parts.push(`From ${formatDate(p.valid_from)}`);
  } else if (p.valid_to) {
    parts.push(`Until ${formatDate(p.valid_to)}`);
  }
  return parts.join(", ");
}

type Form = { plan: RatePlan } | { typeId: string };

// Prices per room type. Types without one are listed too: guests can't book
// them online.
export function RatePlansSetup() {
  const ratePlans = useRatePlans();
  const roomTypes = useRoomTypes();
  const [form, setForm] = useState<Form | null>(null);
  const [query, setQuery] = useState("");

  const types = roomTypes.data;
  const plans = ratePlans.data;
  const today = toApiDate(new Date());

  if (ratePlans.isLoading || roomTypes.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <CenteredSpinner label="Loading rates…" />
      </div>
    );
  }
  const retry = () => {
    void ratePlans.refetch();
    void roomTypes.refetch();
  };
  const retrying = ratePlans.isFetching || roomTypes.isFetching;
  if (!types || !plans) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadError
          title="Couldn't load rates"
          body="Check your connection and try again."
          onRetry={retry}
          retrying={retrying}
        />
      </div>
    );
  }
  if (types.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1 p-8 text-center">
        <Tags className="mb-2 h-8 w-8 text-muted-foreground" />
        <p className="font-medium">Add a room type first</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          Each rate is the price of a room type.
        </p>
        <Link to="/settings#rooms" className={cn(buttonVariants(), "mt-3")}>
          Go to rooms
        </Link>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const groups = types
    .map((type) => {
      const own = plans
        .filter((p) => p.room_type_id === type.id)
        .sort((a, b) => a.base_rate_cents - b.base_rate_cents);
      const typeMatches = type.name.toLowerCase().includes(q);
      return {
        type,
        priced: own.length > 0,
        plans: typeMatches
          ? own
          : own.filter((p) => p.name.toLowerCase().includes(q)),
        typeMatches,
      };
    })
    .filter((g) => g.plans.length > 0 || (g.typeMatches && !g.priced));

  return (
    <>
      {(ratePlans.isError || roomTypes.isError) && (
        <div className="px-4 pt-3">
          <StaleNotice
            updatedAt={Math.min(
              ratePlans.dataUpdatedAt,
              roomTypes.dataUpdatedAt,
            )}
            onRetry={retry}
            retrying={retrying}
          />
        </div>
      )}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-[#f8f9fb] px-4 py-2.5 sm:px-6">
        <div className="relative min-w-0 flex-1 sm:max-w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Room type or rate"
            aria-label="Search rates"
            className="pl-8 shadow-none"
          />
        </div>
        <Button
          data-onboarding="add-rate"
          size="sm"
          className="shrink-0"
          onClick={() => setForm({ typeId: types[0].id })}
        >
          <Plus className="h-4 w-4" />
          Add rate
        </Button>
      </div>

      {groups.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm text-muted-foreground">
            No room type or rate matches “{query.trim()}”.
          </p>
          <Button variant="outline" size="sm" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <div className="setup-button-space min-h-0 flex-1 overflow-y-auto">
          <div
            aria-hidden
            className={cn(
              "sticky top-0 z-20 hidden border-b border-border bg-card px-6 py-2.5 text-xs font-medium text-muted-foreground lg:grid",
              COLUMNS,
            )}
          >
            <span>Room type</span>
            <span>Rate</span>
            <span>Conditions</span>
            <span>Online booking</span>
            <span className="text-right">Per night</span>
          </div>
          {groups.map((g) => (
            <section
              key={g.type.id}
              aria-label={g.type.name}
              className="border-b border-border"
            >
              {!g.priced ? (
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm sm:px-6">
                  <div>
                    <div className="font-medium">{g.type.name}</div>
                    <div className="text-amber-800">
                      No price, so guests can't book it online
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0"
                    aria-label={`Add rate for ${g.type.name}`}
                    onClick={() => setForm({ typeId: g.type.id })}
                  >
                    Add rate
                  </Button>
                </div>
              ) : (
                g.plans.map((p, i) => (
                  <RateRow
                    key={p.id}
                    plan={p}
                    typeName={g.type.name}
                    repeated={i > 0}
                    today={today}
                    onEdit={() => setForm({ plan: p })}
                  />
                ))
              )}
            </section>
          ))}
        </div>
      )}

      {form && (
        <RateDialog
          plan={"plan" in form ? form.plan : null}
          initialTypeId={"plan" in form ? form.plan.room_type_id : form.typeId}
          initialCurrency={plans[0]?.currency ?? "USD"}
          types={types}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}

function RateRow({
  plan,
  typeName,
  repeated,
  today,
  onEdit,
}: {
  plan: RatePlan;
  typeName: string;
  /** Same room type as the row above. */
  repeated: boolean;
  today: string;
  onEdit: () => void;
}) {
  const ended = !!plan.valid_to && toDateInput(plan.valid_to) < today;
  const conditions = conditionsOf(plan);
  return (
    <div
      className={cn(
        "relative grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 px-4 py-3 text-sm transition-colors hover:bg-muted/50 sm:px-6",
        COLUMNS,
      )}
    >
      <div className={cn("font-medium", repeated && "lg:invisible")}>
        {typeName}
      </div>
      <div className="col-start-1 lg:col-start-auto">
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${plan.name}, ${typeName}`}
          className="text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          {plan.name}
        </button>
      </div>
      <div
        className={cn(
          "col-start-1 text-muted-foreground lg:col-start-auto",
          !conditions && "hidden lg:block",
        )}
      >
        {conditions || "None"}
      </div>
      <div
        className={cn(
          "col-start-1 lg:col-start-auto",
          ended ? "text-amber-800" : "text-muted-foreground",
          plan.bookable_online && !ended && "hidden lg:block",
        )}
      >
        {ended ? "Ended" : plan.bookable_online ? "Yes" : "Hotel only"}
      </div>
      <div className="col-start-2 row-start-1 text-right font-semibold tabular-nums lg:col-start-auto lg:row-start-auto">
        {formatMoney(plan.base_rate_cents, plan.currency)}
      </div>
    </div>
  );
}

function RateDialog({
  plan,
  initialTypeId,
  initialCurrency,
  types,
  onClose,
}: {
  plan: RatePlan | null;
  initialTypeId: string;
  initialCurrency: string;
  types: RoomType[];
  onClose: () => void;
}) {
  const [roomTypeId, setRoomTypeId] = useState(initialTypeId);
  const [name, setName] = useState(plan?.name ?? "");
  const [rate, setRate] = useState(centsToInput(plan?.base_rate_cents) || "");
  const [currency, setCurrency] = useState(plan?.currency ?? initialCurrency);
  const [cancellation, setCancellation] = useState(
    plan?.cancellation_policy ?? "",
  );
  const [minStay, setMinStay] = useState(
    plan?.min_stay != null ? String(plan.min_stay) : "",
  );
  const [maxStay, setMaxStay] = useState(
    plan?.max_stay != null ? String(plan.max_stay) : "",
  );
  const [bookableOnline, setBookableOnline] = useState(
    plan?.bookable_online ?? true,
  );
  const [validFrom, setValidFrom] = useState(toDateInput(plan?.valid_from));
  const [validTo, setValidTo] = useState(toDateInput(plan?.valid_to));
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const create = useCreateRatePlan();
  const update = useUpdateRatePlan();
  const remove = useDeleteRatePlan();
  const pending = create.isPending || update.isPending;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const cents = inputToCents(rate);
    if (!(cents > 0)) return setError("Enter a price above zero.");
    if (minStay && maxStay && Number(maxStay) < Number(minStay))
      return setError("The longest stay is shorter than the shortest.");
    if (validFrom && validTo && validTo < validFrom)
      return setError("The last day is before the first day.");
    setError(null);
    const payload = {
      roomTypeId,
      name: name.trim(),
      baseRateCents: cents,
      currency,
      cancellationPolicy: cancellation.trim() || undefined,
      minStay: minStay === "" ? undefined : Number(minStay),
      maxStay: maxStay === "" ? undefined : Number(maxStay),
      bookableOnline,
      validFrom: validFrom || undefined,
      validTo: validTo || undefined,
    };
    const onError = (err: Error) => setError(`Couldn't save: ${err.message}`);
    if (plan) {
      update.mutate({ id: plan.id, ...payload }, { onSuccess: onClose, onError });
    } else {
      create.mutate(payload, { onSuccess: onClose, onError });
    }
  }

  if (plan && confirming) {
    return (
      <ConfirmDialog
        open
        onClose={() => {
          remove.reset();
          setConfirming(false);
        }}
        title={`Delete “${plan.name}”?`}
        description="This can't be undone. A rate that bookings already use can't be deleted."
        loading={remove.isPending}
        error={remove.error?.message}
        onConfirm={() => remove.mutate(plan.id, { onSuccess: onClose })}
      />
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={plan ? plan.name : "Add rate"}
      description={
        plan ? types.find((t) => t.id === plan.room_type_id)?.name : undefined
      }
      footer={
        <>
          {plan && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirming(true)}
              className="mr-auto text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="rate-plan-form"
            disabled={pending || !name.trim() || rate === ""}
          >
            {pending && <Spinner />}
            {plan ? "Save changes" : "Add rate"}
          </Button>
        </>
      }
    >
      <form
        id="rate-plan-form"
        onSubmit={onSubmit}
        noValidate
        className="space-y-4"
      >
        <Field label="Room type" htmlFor="rp-type">
          <Select
            id="rp-type"
            value={roomTypeId}
            onChange={(e) => setRoomTypeId(e.target.value)}
          >
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Rate name" htmlFor="rp-name">
          <Input
            id="rp-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Flexible"
          />
        </Field>
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field label="Price per night" htmlFor="rp-rate">
            <Input
              id="rp-rate"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder="120.00"
            />
          </Field>
          <Field label="Currency" htmlFor="rp-currency">
            <Input
              id="rp-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </Field>
        </div>
        <Checkbox
          id="rp-online"
          checked={bookableOnline}
          onChange={setBookableOnline}
          label="Guests can book it on your booking page"
        />

        <fieldset className="space-y-4 border-t border-border pt-4">
          <legend className="sr-only">Conditions</legend>
          <p aria-hidden className="text-sm font-semibold">
            Conditions{" "}
            <span className="font-normal text-muted-foreground">
              (all optional)
            </span>
          </p>
          <Field label="Cancellation" htmlFor="rp-cancel">
            <Input
              id="rp-cancel"
              value={cancellation}
              onChange={(e) => setCancellation(e.target.value)}
              placeholder="Free until 24 hours before check-in"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shortest stay (nights)" htmlFor="rp-min">
              <Input
                id="rp-min"
                type="number"
                min={1}
                value={minStay}
                onChange={(e) => setMinStay(e.target.value)}
              />
            </Field>
            <Field label="Longest stay (nights)" htmlFor="rp-max">
              <Input
                id="rp-max"
                type="number"
                min={1}
                value={maxStay}
                onChange={(e) => setMaxStay(e.target.value)}
              />
            </Field>
            <Field label="First day" htmlFor="rp-from">
              <Input
                id="rp-from"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
              />
            </Field>
            <Field label="Last day" htmlFor="rp-to">
              <Input
                id="rp-to"
                type="date"
                value={validTo}
                onChange={(e) => setValidTo(e.target.value)}
              />
            </Field>
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
