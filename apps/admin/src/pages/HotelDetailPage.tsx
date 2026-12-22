import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Card, Field, Input, Select, Spinner } from "../components/ui";
import { ApiError } from "../lib/api";
import {
  useAddHotelUser,
  useDeleteHotel,
  useHotel,
  useResetHotelUser,
  useUpdateHotel,
} from "../lib/hooks";
import type { PlatformHotelDetail } from "../types";

const BOOKING_URL = import.meta.env.VITE_BOOKING_URL || "http://localhost:5174";

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="p-4 text-center">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
    </Card>
  );
}

export function HotelDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hotel = useHotel(id);
  const del = useDeleteHotel();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const h = hotel.data;

  return (
    <div className="space-y-5">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        All hotels
      </Link>

      {hotel.isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : hotel.isError || !h ? (
        <Card className="p-6 text-sm text-destructive">
          {hotel.isError ? (hotel.error as Error).message : "Hotel not found."}
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">
                  {h.name}
                </h1>
                <StatusBadge status={h.status} />
              </div>
              <a
                href={`${BOOKING_URL}/${h.slug}`}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-sm text-ring hover:underline"
              >
                /{h.slug}
              </a>
            </div>
            <div className="text-xs text-muted-foreground sm:text-right">
              Created {new Date(h.created_at).toLocaleDateString()}
              <br />
              Deposit:{" "}
              <span className="capitalize">
                {h.deposit_policy_type === "percentage"
                  ? `${h.deposit_percentage ?? 0}%`
                  : h.deposit_policy_type}
              </span>{" "}
              · {h.currency}
            </div>
          </div>

          <StatusControl hotel={h} />

          <EditHotelForm hotel={h} />

          <div className="grid grid-cols-3 gap-3">
            <Stat label="Rooms" value={h.counts.rooms} />
            <Stat label="Reservations" value={h.counts.reservations} />
            <Stat label="Guests" value={h.counts.guests} />
          </div>

          <TeamSection hotel={h} />

          {/* Danger zone */}
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-destructive">
                  Delete hotel
                </div>
                <div className="text-xs text-muted-foreground">
                  Permanently removes the hotel and all its data.
                </div>
              </div>
              {confirming ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Sure?</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={del.isPending}
                    onClick={() =>
                      del.mutate(h.id, {
                        onSuccess: () => navigate("/"),
                        onError: (e) =>
                          setError(
                            e instanceof ApiError
                              ? e.message
                              : "Couldn't delete.",
                          ),
                      })
                    }
                  >
                    {del.isPending && <Spinner />}
                    Delete
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                  Delete
                </Button>
              )}
            </div>
            {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
          </div>
        </>
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: "active" | "suspended" }) {
  return (
    <span
      className={
        "rounded-md px-2 py-0.5 text-xs font-medium capitalize " +
        (status === "active"
          ? "bg-emerald-100 text-emerald-700"
          : "bg-destructive/15 text-destructive")
      }
    >
      {status}
    </span>
  );
}

function StatusControl({ hotel }: { hotel: PlatformHotelDetail }) {
  const update = useUpdateHotel(hotel.id);
  const suspended = hotel.status === "suspended";
  const [error, setError] = useState<string | null>(null);

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <div className="text-sm font-semibold">
          {suspended ? "Hotel is suspended" : "Hotel is active"}
        </div>
        <div className="text-xs text-muted-foreground">
          {suspended
            ? "Staff can't log in and the public booking page is hidden."
            : "Suspending blocks staff logins and hides the public booking page."}
        </div>
      </div>
      <Button
        type="button"
        size="sm"
        variant={suspended ? "primary" : "outline"}
        disabled={update.isPending}
        onClick={() => {
          setError(null);
          update.mutate(
            { status: suspended ? "active" : "suspended" },
            {
              onError: (e) =>
                setError(e instanceof ApiError ? e.message : "Couldn't update."),
            },
          );
        }}
      >
        {update.isPending && <Spinner />}
        {suspended ? "Reactivate" : "Suspend"}
      </Button>
      {error && <p className="w-full text-sm text-destructive">{error}</p>}
    </Card>
  );
}

function EditHotelForm({ hotel }: { hotel: PlatformHotelDetail }) {
  const update = useUpdateHotel(hotel.id);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(hotel.name);
  const [slug, setSlug] = useState(hotel.slug);
  const [currency, setCurrency] = useState(hotel.currency);
  const [depositType, setDepositType] = useState(hotel.deposit_policy_type);
  const [depositPct, setDepositPct] = useState(
    hotel.deposit_percentage?.toString() ?? "",
  );
  const [error, setError] = useState<string | null>(null);

  // Re-sync local fields whenever the hotel data changes.
  useEffect(() => {
    setName(hotel.name);
    setSlug(hotel.slug);
    setCurrency(hotel.currency);
    setDepositType(hotel.deposit_policy_type);
    setDepositPct(hotel.deposit_percentage?.toString() ?? "");
  }, [hotel]);

  if (!open) {
    return (
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
        >
          <Pencil className="h-4 w-4" />
          Edit settings
        </Button>
      </div>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (depositType === "percentage" && !depositPct) {
      setError("Enter a deposit percentage.");
      return;
    }
    update.mutate(
      {
        name: name.trim(),
        slug: slug.trim(),
        currency: currency.trim().toUpperCase(),
        depositPolicyType: depositType as "full" | "percentage" | "none",
        depositPercentage:
          depositType === "percentage" ? Number(depositPct) : null,
      },
      {
        onSuccess: () => setOpen(false),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Couldn't save."),
      },
    );
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="h-name">
            <Input
              id="h-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </Field>
          <Field label="Slug" htmlFor="h-slug">
            <Input
              id="h-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              required
            />
          </Field>
          <Field label="Currency" htmlFor="h-currency">
            <Input
              id="h-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              maxLength={8}
              required
            />
          </Field>
          <Field label="Deposit policy" htmlFor="h-deposit">
            <Select
              id="h-deposit"
              value={depositType}
              onChange={(e) => setDepositType(e.target.value)}
            >
              <option value="none">None</option>
              <option value="full">Full amount</option>
              <option value="percentage">Percentage</option>
            </Select>
          </Field>
          {depositType === "percentage" && (
            <Field label="Deposit %" htmlFor="h-pct">
              <Input
                id="h-pct"
                type="number"
                min={0}
                max={100}
                value={depositPct}
                onChange={(e) => setDepositPct(e.target.value)}
              />
            </Field>
          )}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={update.isPending}>
            {update.isPending && <Spinner />}
            Save
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function TeamSection({ hotel }: { hotel: PlatformHotelDetail }) {
  const addUser = useAddHotelUser(hotel.id);
  const reset = useResetHotelUser(hotel.id);
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("admin");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    addUser.mutate(
      { email: email.trim(), password, role: role as "admin" | "general" },
      {
        onSuccess: () => {
          setAdding(false);
          setEmail("");
          setPassword("");
          setRole("admin");
          setNotice(`Added ${email.trim()}.`);
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Couldn't add user."),
      },
    );
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Team</h2>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setAdding((v) => !v)}
        >
          <Plus className="h-4 w-4" />
          Add user
        </Button>
      </div>

      {adding && (
        <Card className="mb-3 p-4">
          <form onSubmit={submit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Email" htmlFor="u-email">
                <Input
                  id="u-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </Field>
              <Field label="Temp password" htmlFor="u-pw">
                <Input
                  id="u-pw"
                  type="text"
                  value={password}
                  minLength={8}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </Field>
              <Field label="Role" htmlFor="u-role">
                <Select
                  id="u-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="admin">Admin</option>
                  <option value="general">General</option>
                </Select>
              </Field>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" size="sm" disabled={addUser.isPending}>
              {addUser.isPending && <Spinner />}
              Add user
            </Button>
          </form>
        </Card>
      )}

      {notice && <p className="mb-2 text-sm text-emerald-600">{notice}</p>}

      <Card className="divide-y divide-border">
        {hotel.users.map((u) => (
          <div
            key={u.id}
            className="flex items-center justify-between gap-2 px-4 py-2.5"
          >
            <span className="truncate text-sm">{u.email}</span>
            <div className="flex items-center gap-2">
              <span
                className={
                  "rounded-md px-2 py-0.5 text-xs font-medium capitalize " +
                  (u.role === "admin"
                    ? "bg-neutral-900 text-white"
                    : "bg-muted text-muted-foreground")
                }
              >
                {u.role}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={reset.isPending && resettingId === u.id}
                onClick={() => {
                  setNotice(null);
                  setResettingId(u.id);
                  reset.mutate(u.id, {
                    onSuccess: (r) =>
                      setNotice(`Reset code emailed to ${r.email}.`),
                    onError: (err) =>
                      setError(
                        err instanceof ApiError
                          ? err.message
                          : "Couldn't send reset.",
                      ),
                  });
                }}
                title="Email a password-reset code"
              >
                {reset.isPending && resettingId === u.id ? (
                  <Spinner />
                ) : (
                  <KeyRound className="h-4 w-4" />
                )}
                Reset
              </Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
