import { useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Pencil, Plus, Search } from "lucide-react";
import { PageHeader } from "../components/Layout";
import { LoadError, StaleNotice } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { Button, buttonVariants } from "../components/ui/button";
import { Input, Select } from "../components/ui/input";
import { Dialog, ConfirmDialog } from "../components/ui/dialog";
import { Field } from "../components/ui/field";
import { CenteredSpinner, Spinner } from "../components/ui/spinner";
import {
  useGuests,
  useCreateGuest,
  useUpdateGuest,
  useDeleteGuest,
} from "../lib/setup";
import { ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDateShort, toApiDate } from "../lib/format";
import { can } from "../lib/permissions";
import { useReservations } from "../lib/reservations";
import { cn } from "../lib/utils";
import type { Guest, ReservationListItem } from "../types";
import { roomsLabel, shortDay, viewOf } from "./ReservationsPage";

const DOC_TYPES = [
  { value: "", label: "—" },
  { value: "national_id", label: "National ID" },
  { value: "passport", label: "Passport" },
];

const PAGE = 100; // rows drawn at a time; a long history would freeze the page

// ── A guest together with their bookings ─────────────────────────────
interface GuestRow {
  guest: Guest;
  bookings: ReservationListItem[]; // newest stay first
  current: ReservationListItem | null;
  next: ReservationListItem | null;
  last: ReservationListItem | null;
  stays: number; // stays that happened, including one under way
}

const day = (d: string | null) => (d ? d.slice(0, 10) : "");

function rowOf(
  guest: Guest,
  bookings: ReservationListItem[],
  today: string,
): GuestRow {
  const newest = [...bookings].sort((a, b) =>
    day(b.check_in).localeCompare(day(a.check_in)),
  );
  const upcoming = newest.filter((r) => viewOf(r, today) === "upcoming");
  const done = newest.filter((r) => r.status === "checked_out");
  const current = newest.filter((r) => r.status === "active");
  return {
    guest,
    bookings: newest,
    current: current[0] ?? null,
    next: upcoming[upcoming.length - 1] ?? null,
    last: done[0] ?? null,
    stays: current.length + done.length,
  };
}

// ── Views ────────────────────────────────────────────────────────────
type View = "all" | "in-house" | "upcoming" | "past" | "none";

const byName = (a: GuestRow, b: GuestRow) =>
  `${a.guest.last_name} ${a.guest.first_name}`.localeCompare(
    `${b.guest.last_name} ${b.guest.first_name}`,
  );

// Each view opens on the order that answers its question: who leaves next,
// who arrives next, who left last.
const VIEWS: {
  key: View;
  label: string;
  empty: string;
  match: (r: GuestRow) => boolean;
  order: (a: GuestRow, b: GuestRow) => number;
}[] = [
  { key: "all", label: "All", empty: "No guests yet", match: () => true, order: byName },
  {
    key: "in-house",
    label: "In-house",
    empty: "Nobody is checked in",
    match: (r) => r.current !== null,
    order: (a, b) =>
      day(a.current!.check_out).localeCompare(day(b.current!.check_out)) || byName(a, b),
  },
  {
    key: "upcoming",
    label: "Upcoming",
    empty: "No guests on the way",
    match: (r) => r.next !== null,
    order: (a, b) =>
      day(a.next!.check_in).localeCompare(day(b.next!.check_in)) || byName(a, b),
  },
  {
    key: "past",
    label: "Past guests",
    empty: "No past guests yet",
    match: (r) => r.last !== null && r.current === null && r.next === null,
    order: (a, b) =>
      day(b.last!.check_out).localeCompare(day(a.last!.check_out)) || byName(a, b),
  },
  {
    key: "none",
    label: "No bookings",
    empty: "Every guest has a booking",
    match: (r) => r.bookings.length === 0,
    order: byName,
  },
];

// ── Text helpers ─────────────────────────────────────────────────────
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const fullName = (g: Guest) => `${g.first_name} ${g.last_name}`.trim();

// "Cedeno" finds "Cedeño".
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const digits = (s: string | null) => (s ?? "").replace(/\D/g, "");

function documentLabel(g: Guest): string | null {
  if (!g.document_number) return null;
  const type = DOC_TYPES.find((d) => d.value && d.value === g.document_type);
  return type ? `${type.label} ${g.document_number}` : g.document_number;
}

function matchesSearch(g: Guest, query: string): boolean {
  const q = plain(query.trim());
  if (!q) return true;
  const text = plain(
    `${g.first_name} ${g.last_name} ${g.first_name} ${g.email ?? ""} ${g.document_number ?? ""}`,
  );
  if (text.includes(q)) return true;
  // Phone numbers are typed with and without spaces, dashes and brackets.
  const number = digits(q);
  return (
    number.length >= 3 &&
    /^[\d\s()+.-]+$/.test(q) &&
    digits(g.phone).includes(number)
  );
}

// Shared by the column headings and the rows so they stay aligned.
const COLUMNS =
  "xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,1.3fr)_5rem] xl:gap-x-5";

// ── Page ─────────────────────────────────────────────────────────────
export function GuestsPage() {
  const auth = useAuth();
  const canManage = can(auth, "guests", "manage");
  const canSeeStays = can(auth, "reservations", "view");
  const today = toApiDate(new Date());

  const guests = useGuests();
  const reservations = useReservations({}, canSeeStays);
  // Without the bookings we can't tell who is staying, so say nothing about it.
  const staysKnown = canSeeStays && !!reservations.data;

  // View, search and the open guest live in the URL, so Back from a booking
  // returns to the same place.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const view =
    (staysKnown && VIEWS.find((v) => v.key === params.get("view"))) || VIEWS[0];
  const viewBeforeSearch = useRef<View>("all");
  const [limit, setLimit] = useState(PAGE);

  const [form, setForm] = useState<{ guest: Guest | null } | null>(null);
  const [deleting, setDeleting] = useState<Guest | null>(null);
  const deleteGuest = useDeleteGuest();

  function show(next: { view: View; q: string }) {
    const p = new URLSearchParams();
    if (next.view !== "all") p.set("view", next.view);
    if (next.q) p.set("q", next.q);
    setParams(p, { replace: true });
    setLimit(PAGE);
  }
  // A search looks through every guest, and clearing it goes back.
  function search(q: string) {
    if (q && !query) {
      viewBeforeSearch.current = view.key;
      show({ view: "all", q });
    } else if (!q && query) {
      show({ view: view.key === "all" ? viewBeforeSearch.current : view.key, q });
    } else {
      show({ view: view.key, q });
    }
  }
  function openGuest(id: string | null) {
    const p = new URLSearchParams(params);
    if (id) p.set("guest", id);
    else p.delete("guest");
    setParams(p, { replace: true });
  }

  const all = useMemo(() => {
    const byGuest = new Map<string, ReservationListItem[]>();
    for (const r of reservations.data ?? []) {
      const list = byGuest.get(r.guest_id);
      if (list) list.push(r);
      else byGuest.set(r.guest_id, [r]);
    }
    return (guests.data ?? []).map((g) => rowOf(g, byGuest.get(g.id) ?? [], today));
  }, [guests.data, reservations.data, today]);

  const found = useMemo(
    () => all.filter((r) => matchesSearch(r.guest, query)),
    [all, query],
  );
  const matching = found.filter(view.match).sort(view.order);
  const rows = matching.slice(0, limit);
  const hidden = matching.length - rows.length;
  const open = all.find((r) => r.guest.id === params.get("guest"));

  const q = query.trim();
  const noAccess =
    guests.error instanceof ApiError && guests.error.status === 403;
  const stale = [guests, reservations].find((x) => x.isError && x.data);

  return (
    // Header on the canvas; only the list inside the card scrolls.
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Guests"
        description="Find a guest, their details and their stays"
        actions={
          canManage && (
            <Button aria-label="Add guest" onClick={() => setForm({ guest: null })}>
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add guest</span>
            </Button>
          )
        }
      />

      {stale && (
        <StaleNotice
          updatedAt={stale.dataUpdatedAt}
          onRetry={() => {
            void guests.refetch();
            if (canSeeStays) void reservations.refetch();
          }}
          retrying={guests.isFetching || reservations.isFetching}
        />
      )}
      {guests.data && canSeeStays && reservations.isError && !reservations.data && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
        >
          <span>Couldn't load stays, so only contact details are shown.</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void reservations.refetch()}
            disabled={reservations.isFetching}
          >
            {reservations.isFetching && <Spinner />}
            Try again
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
        <div
          className={cn(
            "flex flex-col gap-3 border-b border-border px-3 pt-3 sm:px-4 xl:flex-row-reverse xl:items-center xl:justify-between xl:pt-0",
            !staysKnown && "pb-3 xl:py-3",
          )}
        >
          <div className="relative xl:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Name, email, phone or ID"
              aria-label="Search all guests by name, email, phone or ID number"
              className="h-9 w-full pl-8 shadow-none"
            />
          </div>
          {staysKnown ? (
            <div
              role="group"
              aria-label="Which guests"
              className="-mx-3 flex overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-4 sm:px-2 xl:mx-0 xl:-ml-2 xl:px-0"
            >
              {VIEWS.map((v) => {
                const active = v.key === view.key;
                return (
                  <button
                    key={v.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => show({ view: v.key, q: query })}
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring xl:py-4",
                      active
                        ? "border-blue-600 text-foreground"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {v.label}
                    {guests.data && (
                      <span className="text-xs font-normal tabular-nums text-muted-foreground">
                        {found.filter(v.match).length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            guests.data && (
              <span className="text-sm text-muted-foreground">
                {plural(found.length, "guest")}
              </span>
            )
          )}
        </div>

        {guests.isLoading || (canSeeStays && reservations.isLoading) ? (
          <div className="flex flex-1 items-center justify-center">
            <CenteredSpinner label="Loading guests…" />
          </div>
        ) : noAccess ? (
          <p className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
            Your account can't see guests. Ask an admin if you need access.
          </p>
        ) : !guests.data ? (
          <div className="flex flex-1 items-center justify-center">
            <LoadError
              title="Couldn't load guests"
              body="Your guest list is safe, but we can't show it right now. Check your connection and try again."
              onRetry={() => void guests.refetch()}
              retrying={guests.isFetching}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="text-sm text-muted-foreground">
              {q
                ? `No ${view.key === "all" ? "guest" : `guest under ${view.label}`} matches “${q}”.`
                : `${view.empty}.`}
            </p>
            {q && (
              <Button variant="outline" size="sm" onClick={() => search("")}>
                Clear search
              </Button>
            )}
          </div>
        ) : (
          <div
            key={view.key}
            className="setup-button-space min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
          >
            <div
              aria-hidden
              className={cn(
                "sticky top-0 z-20 hidden h-10 items-center border-b border-border bg-card px-4 text-xs font-medium text-muted-foreground xl:grid",
                COLUMNS,
              )}
            >
              <span>Guest</span>
              <span>Contact</span>
              <span>ID document</span>
              {staysKnown && <span>Stay</span>}
            </div>
            <ul>
              {rows.map((r) => (
                <Row
                  key={r.guest.id}
                  row={r}
                  view={view.key}
                  today={today}
                  staysKnown={staysKnown}
                  onOpen={() => openGuest(r.guest.id)}
                  onEdit={canManage ? () => setForm({ guest: r.guest }) : undefined}
                />
              ))}
            </ul>
            {hidden > 0 && (
              <div className="p-4 text-center">
                <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
                  Show {Math.min(PAGE, hidden)} more of {hidden}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {open && (
        <GuestDialog
          row={open}
          staysKnown={staysKnown}
          canManage={canManage}
          canBook={can(auth, "reservations", "create")}
          onClose={() => openGuest(null)}
          onEdit={() => setForm({ guest: open.guest })}
          onDelete={() => {
            deleteGuest.reset();
            setDeleting(open.guest);
          }}
        />
      )}

      {form && (
        <GuestFormDialog
          guest={form.guest}
          others={(guests.data ?? []).filter((g) => g.id !== form.guest?.id)}
          onOpenOther={(id) => {
            setForm(null);
            openGuest(id);
          }}
          onClose={() => setForm(null)}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={deleting ? `Delete ${fullName(deleting)}?` : ""}
        description={
          deleteGuest.isError
            ? `That didn't work: ${deleteGuest.error.message}`
            : "Their contact details are removed for good. This can't be undone."
        }
        loading={deleteGuest.isPending}
        onConfirm={() =>
          deleting &&
          deleteGuest.mutate(deleting.id, {
            onSuccess: () => {
              setDeleting(null);
              openGuest(null);
            },
          })
        }
      />
    </div>
  );
}

// ── One guest in the list ────────────────────────────────────────────
interface Stay {
  label: string;
  tone: string;
  detail: string;
  problem?: boolean;
}

// The booking that matters most: who is here, then who is coming, then the
// last visit. The Upcoming view is about the next arrival instead.
function stayOf(r: GuestRow, view: View, today: string): Stay | null {
  const { current, next, last } = r;
  if (current && view !== "upcoming") {
    const late = day(current.check_out) < today;
    return {
      label: `In-house · ${roomsLabel(current)}`,
      tone: "bg-emerald-50 text-emerald-900",
      detail: late
        ? `Was due out ${formatDateShort(current.check_out)}`
        : `Leaves ${day(current.check_out) === today ? "today" : shortDay(current.check_out)}`,
      problem: late,
    };
  }
  if (next) {
    const late = day(next.check_in) < today;
    return {
      label: `Arriving · ${roomsLabel(next)}`,
      tone: "bg-blue-50 text-blue-900",
      detail: late
        ? `Was due ${formatDateShort(next.check_in)}`
        : day(next.check_in) === today
          ? "Today"
          : shortDay(next.check_in),
      problem: late,
    };
  }
  if (last) {
    return {
      label: "Past guest",
      tone: "bg-slate-100 text-slate-700",
      // The booked date is all we have, and it's wrong if they went early.
      detail:
        day(last.check_out) > today
          ? "Left early"
          : `Left ${shortDay(last.check_out)}`,
    };
  }
  return null;
}

function Row({
  row,
  view,
  today,
  staysKnown,
  onOpen,
  onEdit,
}: {
  row: GuestRow;
  view: View;
  today: string;
  staysKnown: boolean;
  onOpen: () => void;
  onEdit?: () => void;
}) {
  const g = row.guest;
  const stay = staysKnown ? stayOf(row, view, today) : null;
  const doc = documentLabel(g);
  return (
    <li
      className={cn(
        "relative grid gap-x-3 gap-y-1 border-b border-border px-4 py-3 text-sm transition-colors hover:bg-muted/50 sm:grid-cols-2 xl:min-h-[4rem] xl:items-center",
        COLUMNS,
      )}
    >
      <div className="min-w-0">
        {/* Stretched over the row, so anywhere that isn't a link opens it. */}
        <button
          type="button"
          onClick={onOpen}
          className="block max-w-full truncate text-left font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
        >
          {fullName(g)}
        </button>
        {row.stays > 1 && (
          <div className="text-xs text-muted-foreground">
            {plural(row.stays, "stay")}
          </div>
        )}
      </div>

      <div className="min-w-0 sm:row-start-2 xl:row-start-auto">
        <Contact guest={g} />
      </div>

      <div
        className={cn(
          "min-w-0 truncate text-muted-foreground sm:row-start-3 xl:row-start-auto xl:block",
          !doc && "hidden",
        )}
        title={doc ?? undefined}
      >
        {doc ?? "—"}
      </div>

      {staysKnown && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 sm:col-start-2 sm:row-span-3 sm:row-start-1 xl:col-start-auto xl:row-span-1 xl:row-start-auto">
          {stay ? (
            <>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium",
                  stay.tone,
                )}
              >
                {stay.label}
              </span>
              <span
                className={cn(
                  "text-xs",
                  stay.problem ? "font-medium text-red-700" : "text-muted-foreground",
                )}
              >
                {stay.detail}
              </span>
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              {row.bookings.length === 0 ? "No bookings" : "No stays yet"}
            </span>
          )}
        </div>
      )}

      {onEdit && (
        <div className="relative z-10 hidden justify-self-end xl:col-start-5 xl:block">
          <Button
            size="sm"
            variant="outline"
            aria-label={`Edit ${fullName(g)}`}
            onClick={onEdit}
          >
            Edit
          </Button>
        </div>
      )}
    </li>
  );
}

// Tapping calls or writes to the guest straight away.
function Contact({ guest }: { guest: Guest }) {
  if (!guest.email && !guest.phone) {
    return <span className="text-muted-foreground">No contact details</span>;
  }
  const link =
    "relative z-10 inline-block max-w-full truncate rounded align-bottom hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <>
      {guest.phone && (
        <div>
          <a href={`tel:${guest.phone.replace(/[^\d+]/g, "")}`} className={link}>
            {guest.phone}
          </a>
        </div>
      )}
      {guest.email && (
        <div>
          <a
            href={`mailto:${guest.email}`}
            className={cn(link, "text-muted-foreground")}
          >
            {guest.email}
          </a>
        </div>
      )}
    </>
  );
}

// ── One guest: details and every booking ─────────────────────────────
function GuestDialog({
  row,
  staysKnown,
  canManage,
  canBook,
  onClose,
  onEdit,
  onDelete,
}: {
  row: GuestRow;
  staysKnown: boolean;
  canManage: boolean;
  canBook: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const g = row.guest;
  const hasBookings = row.bookings.length > 0;
  return (
    <Dialog
      open
      onClose={onClose}
      title={fullName(g)}
      description={
        staysKnown
          ? row.stays > 0
            ? plural(row.stays, "stay")
            : "No stays yet"
          : undefined
      }
      footer={
        canManage || canBook ? (
          <>
            {canManage && !(staysKnown && hasBookings) && (
              <Button
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={onDelete}
              >
                Delete
              </Button>
            )}
            {canManage && (
              <Button variant="outline" onClick={onEdit}>
                <Pencil className="h-4 w-4" />
                Edit
              </Button>
            )}
            {canBook && (
              <Link
                to={`/reservations/new?guestId=${g.id}`}
                className={buttonVariants()}
              >
                New reservation
              </Link>
            )}
          </>
        ) : undefined
      }
    >
      <div className="divide-y divide-border">
        <Section heading="Contact">
          <div className="text-sm">
            <Contact guest={g} />
          </div>
        </Section>
        <Section heading="ID document">
          <p className="text-sm">
            {documentLabel(g) ?? (
              <span className="text-muted-foreground">Not recorded</span>
            )}
          </p>
        </Section>
        {staysKnown && (
          <Section heading="Bookings">
            {hasBookings ? (
              <ul className="-mx-2">
                {row.bookings.map((b) => (
                  <li key={b.id}>
                    <Link
                      to={`/reservations/${b.id}`}
                      className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium">
                          {shortDay(b.check_in)} – {shortDay(b.check_out)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Room {roomsLabel(b)} · {b.booking_ref}
                        </span>
                      </span>
                      <StatusBadge status={b.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No bookings yet</p>
            )}
            {canManage && hasBookings && (
              <p className="mt-2 text-xs text-muted-foreground">
                Guests with bookings can't be deleted.
              </p>
            )}
          </Section>
        )}
      </div>
    </Dialog>
  );
}

function Section({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section className="py-4 first:pt-0 last:pb-0">
      <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">
        {heading}
      </h3>
      {children}
    </section>
  );
}

function GuestFormDialog({
  guest,
  others,
  onOpenOther,
  onClose,
}: {
  guest: Guest | null;
  others: Guest[];
  onOpenOther: (id: string) => void;
  onClose: () => void;
}) {
  const isEdit = !!guest;
  const [firstName, setFirstName] = useState(guest?.first_name ?? "");
  const [lastName, setLastName] = useState(guest?.last_name ?? "");
  const [email, setEmail] = useState(guest?.email ?? "");
  const [phone, setPhone] = useState(guest?.phone ?? "");
  const [documentType, setDocumentType] = useState(guest?.document_type ?? "");
  const [documentNumber, setDocumentNumber] = useState(
    guest?.document_number ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  const create = useCreateGuest();
  const update = useUpdateGuest();
  const pending = create.isPending || update.isPending;

  // Point out a guest who is already on file, so they don't end up twice.
  const twin = others.find(
    (g) =>
      (email.trim() !== "" &&
        g.email?.toLowerCase() === email.trim().toLowerCase()) ||
      (digits(phone).length >= 7 && digits(g.phone) === digits(phone)) ||
      (documentNumber.trim() !== "" &&
        g.document_number?.toLowerCase() === documentNumber.trim().toLowerCase()),
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const payload = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      documentType: documentType || undefined,
      documentNumber: documentNumber.trim() || undefined,
    };
    const onError = (err: unknown) =>
      setError(err instanceof ApiError ? err.message : "Failed to save guest.");

    if (isEdit && guest) {
      update.mutate({ id: guest.id, ...payload }, { onSuccess: onClose, onError });
    } else {
      create.mutate(payload, { onSuccess: onClose, onError });
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? `Edit ${guest?.first_name} ${guest?.last_name}` : "Add guest"}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="guest-form"
            disabled={pending || !firstName.trim() || !lastName.trim()}
          >
            {pending && <Spinner />}
            {isEdit ? "Save changes" : "Add guest"}
          </Button>
        </>
      }
    >
      <form id="guest-form" onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" htmlFor="g-first">
            <Input
              id="g-first"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          </Field>
          <Field label="Last name" htmlFor="g-last">
            <Input
              id="g-last"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Email" htmlFor="g-email">
            <Input
              id="g-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Phone" htmlFor="g-phone">
            <Input
              id="g-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Document type" htmlFor="g-doctype">
            <Select
              id="g-doctype"
              value={documentType}
              onChange={(e) => setDocumentType(e.target.value)}
            >
              {DOC_TYPES.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Document number" htmlFor="g-docnum">
            <Input
              id="g-docnum"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
            />
          </Field>
        </div>

        {twin && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {fullName(twin)} already has these details.{" "}
            <button
              type="button"
              onClick={() => onOpenOther(twin.id)}
              className="font-medium underline"
            >
              Open {twin.first_name}
            </button>
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
