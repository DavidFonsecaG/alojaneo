import type { TransactionSql } from "postgres";

// The setup checklist, in order. This is its only definition: the API sends
// each step's keys, screen and minutes to the staff app, which adds the text.
export type OnboardingStepId =
  | "booking_page"
  | "room_types"
  | "rooms"
  | "rates"
  | "team"
  | "test_reservation";

type Permissions = Record<string, Record<string, boolean>> | null;

interface StepDefinition {
  id: OnboardingStepId;
  /** Prefix of the step's texts in the staff app's language files. */
  i18nKey: string;
  /** Staff app screen where the step is done. */
  route: string;
  /** `data-onboarding` value of the control to point at on that screen. */
  target: string;
  minutes: number;
  /** Who can do the step. Admins can do everything; "admin" means only they
   *  can, because the Settings screen is theirs. */
  access: "admin" | { module: string; action: string };
  optional: boolean;
}

export const ONBOARDING_STEPS: readonly StepDefinition[] = [
  {
    id: "booking_page",
    i18nKey: "onboarding.steps.booking_page",
    route: "/settings#booking",
    target: "banner-photo",
    minutes: 3,
    access: "admin",
    optional: false,
  },
  {
    id: "room_types",
    i18nKey: "onboarding.steps.room_types",
    route: "/settings#rooms",
    target: "add-room-type",
    minutes: 4,
    access: "admin",
    optional: false,
  },
  {
    id: "rooms",
    i18nKey: "onboarding.steps.rooms",
    route: "/settings#rooms",
    target: "add-room",
    minutes: 5,
    access: "admin",
    optional: false,
  },
  {
    id: "rates",
    i18nKey: "onboarding.steps.rates",
    route: "/settings#rates",
    target: "add-rate",
    minutes: 4,
    access: "admin",
    optional: false,
  },
  {
    id: "team",
    i18nKey: "onboarding.steps.team",
    route: "/settings#users",
    target: "add-person",
    minutes: 2,
    access: "admin",
    optional: true,
  },
  {
    id: "test_reservation",
    i18nKey: "onboarding.steps.test_reservation",
    route: "/reservations/new",
    target: "reservation-guest",
    minutes: 2,
    access: { module: "reservations", action: "create" },
    optional: false,
  },
];

export function findStep(id: string): StepDefinition | undefined {
  return ONBOARDING_STEPS.find((s) => s.id === id);
}

function canDo(step: StepDefinition, role: string, permissions: Permissions) {
  if (role === "admin") return true;
  if (step.access === "admin") return false;
  return !!permissions?.[step.access.module]?.[step.access.action];
}

export type OnboardingStepStatus = "todo" | "done" | "skipped";

export interface OnboardingView {
  /** For the hotel, not the user: `finished` stays once every step was done. */
  status: "active" | "dismissed" | "finished";
  /** Whether this user may skip steps and hide the checklist for the hotel. */
  canManage: boolean;
  steps: {
    id: OnboardingStepId;
    i18nKey: string;
    route: string;
    target: string;
    minutes: number;
    optional: boolean;
    status: OnboardingStepStatus;
  }[];
  /** Counts only the steps this user can see. Skipped steps are completed. */
  progress: { completed: number; total: number; minutesLeft: number };
}

// Runs inside withTenant, so every table below is already limited to the
// hotel by row-level security. `hotels` has none and is filtered by id.
export async function readOnboarding(
  tx: TransactionSql,
  who: { hotelId: string; userId: string; role: string },
): Promise<OnboardingView> {
  const [row] = await tx`
    select
      exists (
        select 1 from hotels
        where id = ${who.hotelId} and name <> '' and banner_url is not null
      ) as booking_page,
      exists (select 1 from room_types) as room_types,
      exists (select 1 from rooms) as rooms,
      exists (select 1 from room_types) and not exists (
        select 1 from room_types rt
        where not exists (
          select 1 from rate_plans rp where rp.room_type_id = rt.id
        )
      ) as rates,
      exists (
        select 1 from hotel_users
        where hotel_id = ${who.hotelId} and user_id <> ${who.userId}
      ) as team,
      exists (select 1 from reservations) as test_reservation,
      (
        select permissions from hotel_users
        where hotel_id = ${who.hotelId} and user_id = ${who.userId}
      ) as permissions,
      (select skipped_steps from onboarding_state) as skipped_steps,
      (select dismissed_at from onboarding_state) as dismissed_at,
      (select finished_at from onboarding_state) as finished_at
  `;

  const skipped = new Set((row.skipped_steps as string[] | null) ?? []);
  const statusOf = (s: StepDefinition): OnboardingStepStatus =>
    row[s.id] ? "done" : s.optional && skipped.has(s.id) ? "skipped" : "todo";

  // Remember the first time everything was done, so that a room type added
  // years later doesn't bring the setup checklist back.
  let finished = row.finished_at !== null;
  if (!finished && ONBOARDING_STEPS.every((s) => statusOf(s) !== "todo")) {
    await tx`
      insert into onboarding_state (hotel_id, finished_at)
      values (${who.hotelId}, now())
      on conflict (hotel_id) do update
        set finished_at = coalesce(onboarding_state.finished_at, now()),
            updated_at = now()
    `;
    finished = true;
  }

  const steps = ONBOARDING_STEPS.filter((s) =>
    canDo(s, who.role, row.permissions as Permissions),
  ).map((s) => ({
    id: s.id,
    i18nKey: s.i18nKey,
    route: s.route,
    target: s.target,
    minutes: s.minutes,
    optional: s.optional,
    status: statusOf(s),
  }));
  const todo = steps.filter((s) => s.status === "todo");

  return {
    status: finished
      ? "finished"
      : row.dismissed_at !== null
        ? "dismissed"
        : "active",
    canManage: who.role === "admin",
    steps,
    progress: {
      completed: steps.length - todo.length,
      total: steps.length,
      minutesLeft: todo.reduce((sum, s) => sum + s.minutes, 0),
    },
  };
}
