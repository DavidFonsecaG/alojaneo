import { useState, type FormEvent } from "react";
import { Trash2, UserPlus } from "lucide-react";
import { LoadError, StaleNotice } from "./States";
import { Button } from "./ui/button";
import { ConfirmDialog, Dialog } from "./ui/dialog";
import { Field } from "./ui/field";
import { Input } from "./ui/input";
import { CenteredSpinner, Spinner } from "./ui/spinner";
import { useAuth } from "../lib/auth";
import { PERMISSION_MODULES } from "../lib/permissions";
import {
  useCreateUser,
  useDeleteUser,
  useUpdateUser,
  useUsers,
} from "../lib/setup";
import type { HotelUser, PermissionMatrix, Role } from "../types";

// Starting points for the usual jobs; everything can be adjusted after.
const PRESETS: { label: string; perms: PermissionMatrix }[] = [
  {
    label: "Front desk",
    perms: {
      reservations: { view: true, create: true, update: true, cancel: false },
      rooms: { view: true, manage: false },
      guests: { view: true, manage: true },
      payments: { view: true, manage: false },
      housekeeping: { view: true, manage: false },
    },
  },
  {
    label: "Housekeeping",
    perms: { housekeeping: { view: true, manage: true } },
  },
];

const list = (items: string[]) =>
  items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

// "Can change reservations and guests. Can view rooms."
function accessOf(m: HotelUser): string {
  if (m.role === "admin") return "Can see and change everything";
  const change: string[] = [];
  const view: string[] = [];
  for (const mod of PERMISSION_MODULES) {
    const p = m.permissions?.[mod.key] ?? {};
    const label = mod.label.toLowerCase();
    if (mod.actions.some((a) => a.key !== "view" && p[a.key])) change.push(label);
    else if (p.view) view.push(label);
  }
  const parts = [
    change.length > 0 && `Can change ${list(change)}.`,
    view.length > 0 && `Can view ${list(view)}.`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "No access to anything yet";
}

export function UsersSettings() {
  const { user } = useAuth();
  const users = useUsers();
  const [form, setForm] = useState<HotelUser | "new" | null>(null);

  if (users.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <CenteredSpinner label="Loading your team…" />
      </div>
    );
  }
  if (!users.data) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadError
          title="Couldn't load your team"
          body="Check your connection and try again."
          onRetry={() => void users.refetch()}
          retrying={users.isFetching}
        />
      </div>
    );
  }

  return (
    <>
      {users.isError && (
        <div className="px-4 pt-3">
          <StaleNotice
            updatedAt={users.dataUpdatedAt}
            onRetry={() => void users.refetch()}
            retrying={users.isFetching}
          />
        </div>
      )}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-[#f8f9fb] px-4 py-2.5 sm:px-6">
        <p className="text-xs text-muted-foreground">
          {users.data.length === 1
            ? "Only you can sign in"
            : `${users.data.length} people can sign in`}
        </p>
        <Button
          size="sm"
          data-onboarding="add-person"
          onClick={() => setForm("new")}
        >
          <UserPlus className="h-4 w-4" />
          Add person
        </Button>
      </div>
      <ul className="setup-button-space min-h-0 flex-1 overflow-y-auto">
        {users.data.map((m) => {
          const isSelf = m.user_id === user?.userId;
          return (
            <li
              key={m.id}
              className="flex items-center justify-between gap-4 border-b border-border px-4 py-3.5 text-sm sm:px-6"
            >
              <div className="min-w-0">
                <div className="break-words font-medium">
                  {m.email}
                  {isSelf && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      (you)
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  {m.role === "admin" && "Admin. "}
                  {accessOf(m)}
                </div>
              </div>
              {/* Nobody can change or remove their own account. */}
              {!isSelf && (
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0"
                  aria-label={`Edit ${m.email}`}
                  onClick={() => setForm(m)}
                >
                  Edit
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      {form && (
        <UserDialog
          member={form === "new" ? null : form}
          onClose={() => setForm(null)}
        />
      )}
    </>
  );
}

function PermissionEditor({
  perms,
  onChange,
}: {
  perms: PermissionMatrix;
  onChange: (perms: PermissionMatrix) => void;
}) {
  // Changing something needs seeing it: ticking any action ticks View, and
  // unticking View clears the rest.
  function toggle(mod: string, action: string, on: boolean) {
    const next =
      action === "view" && !on
        ? {}
        : { ...perms[mod], [action]: on, ...(on ? { view: true } : {}) };
    onChange({ ...perms, [mod]: next });
  }
  return (
    <div className="divide-y divide-border rounded-2xl border border-border">
      {PERMISSION_MODULES.map((mod) => (
        <div
          key={mod.key}
          role="group"
          aria-label={mod.label}
          className="grid gap-x-3 gap-y-1.5 px-4 py-2.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]"
        >
          <span className="font-medium">{mod.label}</span>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {mod.actions.map((a) => (
              <label
                key={a.key}
                className="flex cursor-pointer items-center gap-1.5"
              >
                <input
                  type="checkbox"
                  checked={!!perms[mod.key]?.[a.key]}
                  onChange={(e) => toggle(mod.key, a.key, e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {a.label}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function UserDialog({
  member,
  onClose,
}: {
  member: HotelUser | null;
  onClose: () => void;
}) {
  const create = useCreateUser();
  const update = useUpdateUser();
  const remove = useDeleteUser();
  const pending = create.isPending || update.isPending;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>(member?.role ?? "general");
  const [perms, setPerms] = useState<PermissionMatrix>(
    member?.permissions ?? (member ? {} : PRESETS[0].perms),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!member && !email.trim()) return setError("Enter their email.");
    if (!member && password.length < 8)
      return setError("Use a password of at least 8 characters.");
    setError(null);
    const access = {
      role,
      ...(role === "general" ? { permissions: perms } : {}),
    };
    const done = {
      onSuccess: onClose,
      onError: (err: Error) => setError(`Couldn't save: ${err.message}`),
    };
    if (member) update.mutate({ id: member.id, ...access }, done);
    else create.mutate({ email: email.trim(), password, ...access }, done);
  }

  if (member && confirming) {
    return (
      <ConfirmDialog
        open
        onClose={() => {
          remove.reset();
          setConfirming(false);
        }}
        title={`Remove ${member.email}?`}
        description="They won't be able to sign in to your hotel anymore."
        confirmLabel="Remove"
        loading={remove.isPending}
        error={remove.error?.message}
        onConfirm={() => remove.mutate(member.id, { onSuccess: onClose })}
      />
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={member ? member.email : "Add person"}
      description={
        member
          ? undefined
          : "They sign in with this email and password, plus a code we email them."
      }
      footer={
        <>
          {member && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirming(true)}
              className="mr-auto text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              Remove
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="user-form" disabled={pending}>
            {pending && <Spinner />}
            {member ? "Save changes" : "Add person"}
          </Button>
        </>
      }
    >
      <form
        id="user-form"
        onSubmit={submit}
        className="space-y-5"
        autoComplete="off"
      >
        {!member && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email" htmlFor="u-email">
              <Input
                id="u-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@hotel.com"
                autoComplete="off"
              />
            </Field>
            <Field
              label="First password"
              htmlFor="u-pass"
              hint="At least 8 characters. They can change it later."
            >
              <Input
                id="u-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </Field>
          </div>
        )}

        <fieldset>
          <legend className="text-sm font-medium">Access</legend>
          <div className="mt-2 space-y-2.5 text-sm">
            {(
              [
                ["general", "Only what you choose below"],
                ["admin", "Admin: everything, including settings and team"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex cursor-pointer items-center gap-2"
              >
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                  className="h-4 w-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {role === "general" && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Fill in for:</span>
              {PRESETS.map((p) => (
                <Button
                  key={p.label}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setPerms(p.perms)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <PermissionEditor perms={perms} onChange={setPerms} />
          </div>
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
