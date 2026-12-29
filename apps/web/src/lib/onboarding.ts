import { useCallback, useRef, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { useAuth } from "./auth";
import { isMessageKey } from "./i18n";

// The steps and their rules are defined once, in the API
// (apps/api/src/lib/onboarding.ts). Their text is in src/locales.
export interface OnboardingStep {
  id: string;
  i18nKey: string;
  route: string;
  target: string;
  minutes: number;
  optional: boolean;
  status: "todo" | "done" | "skipped";
}

export interface Onboarding {
  status: "active" | "dismissed" | "finished";
  canManage: boolean;
  steps: OnboardingStep[];
  progress: { completed: number; total: number; minutesLeft: number };
}

// Saves that can complete a step invalidate this prefix.
export const ONBOARDING_KEY = ["onboarding"];

function useOnboardingKey() {
  const { user } = useAuth();
  return [...ONBOARDING_KEY, user?.hotelId, user?.userId];
}

export function useOnboarding() {
  return useQuery({
    queryKey: useOnboardingKey(),
    queryFn: () => api.get<Onboarding>("/onboarding"),
    // A step this version of the app has no text for can't be shown.
    select: (d) =>
      d.steps.every((s) => isMessageKey(`${s.i18nKey}.title`))
        ? d
        : { ...d, steps: d.steps.filter((s) => isMessageKey(`${s.i18nKey}.title`)) },
  });
}

function useOnboardingChange<T>(fn: (arg: T) => Promise<Onboarding>) {
  const qc = useQueryClient();
  const key = useOnboardingKey();
  return useMutation({
    mutationFn: fn,
    onSuccess: (view) => qc.setQueryData(key, view),
  });
}

export function useSkipStep() {
  return useOnboardingChange(
    ({ id, skipped }: { id: string; skipped: boolean }) =>
      api.put<Onboarding>(`/onboarding/steps/${id}/skip`, { skipped }),
  );
}

export function useDismissOnboarding() {
  return useOnboardingChange((dismissed: boolean) =>
    api.put<Onboarding>("/onboarding/dismissed", { dismissed }),
  );
}

// ── Opening it from elsewhere (the account menu) ────────────────────
const OPEN_EVENT = "alojaneo:open-onboarding";

export function openOnboarding() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function onOpenOnboarding(fn: () => void): () => void {
  window.addEventListener(OPEN_EVENT, fn);
  return () => window.removeEventListener(OPEN_EVENT, fn);
}

// ── Keeping the button off bottom bars ──────────────────────────────
// Bars with buttons at the bottom of a page (Save changes, Undo) register
// here, and the floating button moves above any that reaches its corner.
const CORNER_PX = 84;
const bars = new Set<HTMLElement>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const observer =
  typeof ResizeObserver === "undefined" ? null : new ResizeObserver(notify);

/** Ref for a bottom bar the setup button must not cover. */
export function useSetupButtonClearance() {
  const current = useRef<HTMLElement | null>(null);
  return useCallback((el: HTMLElement | null) => {
    if (current.current) {
      bars.delete(current.current);
      observer?.unobserve(current.current);
    }
    current.current = el;
    if (el) {
      bars.add(el);
      observer?.observe(el);
    }
    notify();
  }, []);
}

function barHeight(): number {
  let height = 0;
  for (const el of bars) {
    const r = el.getBoundingClientRect();
    const inCorner =
      r.height > 0 &&
      r.right > window.innerWidth - CORNER_PX &&
      r.bottom > window.innerHeight - CORNER_PX;
    if (inCorner) height = Math.max(height, window.innerHeight - r.top);
  }
  return Math.round(height);
}

/** Height of the bar at the bottom right of the window, 0 without one. */
export function useBottomBarHeight(): number {
  return useSyncExternalStore((cb) => {
    listeners.add(cb);
    window.addEventListener("resize", cb);
    return () => {
      listeners.delete(cb);
      window.removeEventListener("resize", cb);
    };
  }, barHeight);
}
