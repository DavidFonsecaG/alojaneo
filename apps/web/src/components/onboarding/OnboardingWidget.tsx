import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  ListChecks,
  X,
} from "lucide-react";
import { Button, buttonVariants } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { useAuth } from "../../lib/auth";
import {
  isMessageKey,
  useI18n,
  type Translate,
} from "../../lib/i18n";
import {
  onOpenOnboarding,
  useBottomBarHeight,
  useDismissOnboarding,
  useOnboarding,
  useSkipStep,
  type Onboarding,
  type OnboardingStep,
} from "../../lib/onboarding";
import { useMe } from "../../lib/setup";
import { cn } from "../../lib/utils";
import { pointAt, stopPointing } from "./pointAt";

const BOOKING_URL =
  import.meta.env.VITE_BOOKING_URL || "https://book.alojaneo.com";

// Where "Need help?" goes: WhatsApp, a chat or an email address.
// Without one (or with anything else, such as a javascript: link) it's hidden.
const HELP_URL = /^(https:\/\/|mailto:)/i.test(import.meta.env.VITE_HELP_URL ?? "")
  ? import.meta.env.VITE_HELP_URL
  : undefined;

// Button position and size, in px.
const RIGHT = 20;
const BOTTOM = 8;
const BUTTON = 48;

// Open or closed is each person's own choice, remembered in this browser.
// `null` means they have never seen the checklist here.
const openKey = (userId: string) => `alojaneo.onboarding.${userId}`;
function loadOpen(userId: string): boolean | null {
  try {
    const raw = localStorage.getItem(openKey(userId));
    return raw === null ? null : raw === "open";
  } catch {
    return false; // can't remember, so don't open on every visit
  }
}
function saveOpen(userId: string, open: boolean) {
  try {
    localStorage.setItem(openKey(userId), open ? "open" : "closed");
  } catch {
    /* ignore */
  }
}

export default function OnboardingWidget() {
  const { user } = useAuth();
  // Keyed so that signing in as someone else starts from their own choice.
  return user ? <Widget key={user.userId} userId={user.userId} /> : null;
}

function Widget({ userId }: { userId: string }) {
  const { t, lang } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const query = useOnboarding();
  const dismiss = useDismissOnboarding();
  const barHeight = useBottomBarHeight();
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(() => loadOpen(userId) ?? false);
  // Opened from the account menu, even if the checklist is hidden or finished.
  const [reopened, setReopened] = useState(false);
  // The last step was completed just now, not on an earlier visit.
  const [celebrating, setCelebrating] = useState(false);

  const data = query.data;
  const hasSteps = !!data && data.steps.length > 0;
  const allDone = hasSteps && data.progress.completed === data.progress.total;

  const wasPending = useRef(false);
  useEffect(() => {
    if (!hasSteps) return;
    if (allDone && wasPending.current && data.status !== "dismissed") {
      setCelebrating(true);
      setOpen(true);
    }
    if (!allDone) setCelebrating(false);
    wasPending.current = !allDone;
  }, [hasSteps, allDone, data?.status]);

  const active = hasSteps && data.status === "active" && !allDone;
  const visible = active || reopened || celebrating;
  const showPanel = visible && open;

  // First login: open it once, without taking the keyboard focus.
  useEffect(() => {
    if (!active || loadOpen(userId) !== null) return;
    setOpen(true);
    saveOpen(userId, true);
  }, [active, userId]);

  const { refetch } = query;
  const focusPanel = useCallback(
    () => requestAnimationFrame(() => panelRef.current?.focus()),
    [],
  );
  const openPanel = useCallback(() => {
    stopPointing();
    setOpen(true);
    saveOpen(userId, true);
    void refetch();
    focusPanel();
  }, [userId, refetch, focusPanel]);

  const close = useCallback(
    ({ focus = true } = {}) => {
      setOpen(false);
      setReopened(false);
      setCelebrating(false);
      saveOpen(userId, false);
      if (!focus) return;
      requestAnimationFrame(() => {
        // The button is gone after the last step, or if it was hidden.
        // On a phone the account menu is off screen, in the closed drawer.
        const account = document.querySelector<HTMLElement>(
          "[data-account-menu]",
        );
        const inView = !!account && account.getBoundingClientRect().left >= 0;
        (buttonRef.current ?? (inView ? account : null))?.focus();
      });
    },
    [userId],
  );

  const restore = dismiss.mutate;
  const canRestore = data?.status === "dismissed" && data.canManage;
  useEffect(
    () =>
      onOpenOnboarding(() => {
        if (canRestore) restore(false);
        setReopened(true);
        openPanel();
      }),
    [canRestore, restore, openPanel],
  );

  // Esc closes the panel, unless it's meant for a dialog or menu above it.
  useEffect(() => {
    if (!showPanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showPanel, close]);

  // Pages leave room under their lists while the button is there (index.css).
  useEffect(() => {
    if (!visible) return;
    document.documentElement.dataset.setupButton = "true";
    return () => {
      delete document.documentElement.dataset.setupButton;
    };
  }, [visible]);

  // "Go" on a step: change screen, then point at the control once there.
  const pointTo = useRef<OnboardingStep | null>(null);
  function go(step: OnboardingStep) {
    pointTo.current = step;
    close({ focus: false });
    navigate(step.route);
  }
  useEffect(() => {
    stopPointing();
    const step = pointTo.current;
    pointTo.current = null;
    if (!step) return;
    void pointAt(step.target, {
      title: stepText(t, step, "title"),
      hint: stepText(t, step, "hint"),
      close: t("onboarding.close"),
      lang,
    });
    // Only when the screen changes, not when the language does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);
  useEffect(() => stopPointing, []);

  if (!visible) return null;

  const left = data ? data.progress.total - data.progress.completed : 0;
  const bottom = barHeight + BOTTOM;

  return (
    <div lang={lang}>
      {showPanel && (
        <Panel
          ref_={panelRef}
          id={panelId}
          bottom={bottom + BUTTON + 12}
          data={data}
          loadFailed={query.isError}
          loading={query.isFetching}
          onRetry={() => void refetch()}
          celebrating={celebrating}
          onGo={go}
          onClose={() => close()}
          onDismissed={() => close()}
          t={t}
        />
      )}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : openPanel())}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={
          open
            ? `${t("onboarding.title")}: ${t("onboarding.close")}`
            : left > 0
              ? t("onboarding.openPending", { count: left })
              : t("onboarding.open")
        }
        style={{ right: RIGHT, bottom: `calc(${bottom}px + env(safe-area-inset-bottom))` }}
        className="fixed z-30 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25 transition-[background-color,bottom] duration-200 hover:bg-[#20355c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
      >
        {open ? (
          <ChevronDown className="h-6 w-6" aria-hidden />
        ) : (
          <ListChecks className="h-[1.375rem] w-[1.375rem]" aria-hidden />
        )}
        {!open && left > 0 && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-blue-600 px-1 text-xs font-semibold tabular-nums text-white ring-2 ring-white"
          >
            {left}
          </span>
        )}
      </button>
    </div>
  );
}

function stepText(
  t: Translate,
  step: OnboardingStep,
  part: "title" | "body" | "cta" | "hint",
): string {
  const key = `${step.i18nKey}.${part}`;
  return isMessageKey(key) ? t(key) : "";
}

// ── Panel ────────────────────────────────────────────────────────────
function Panel({
  ref_,
  id,
  bottom,
  data,
  loadFailed,
  loading,
  onRetry,
  celebrating,
  onGo,
  onClose,
  onDismissed,
  t,
}: {
  ref_: Ref<HTMLDivElement>;
  id: string;
  bottom: number;
  data: Onboarding | undefined;
  loadFailed: boolean;
  loading: boolean;
  onRetry: () => void;
  celebrating: boolean;
  onGo: (step: OnboardingStep) => void;
  onClose: () => void;
  onDismissed: () => void;
  t: Translate;
}) {
  const titleId = `${id}-title`;
  const retry = (
    <button
      type="button"
      onClick={onRetry}
      disabled={loading}
      className="font-medium underline underline-offset-2"
    >
      {t("onboarding.retry")}
    </button>
  );
  return (
    <div
      ref={ref_}
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={
        { "--panel-bottom": `calc(${bottom}px + env(safe-area-inset-bottom))` } as React.CSSProperties
      }
      className={cn(
        "fixed bottom-[var(--panel-bottom)] z-30 flex flex-col overflow-hidden rounded-3xl bg-card shadow-[0_8px_48px_rgb(16_24_40/0.24)] focus:outline-none motion-safe:animate-fade-in",
        // Phone: nearly the whole screen. From sm: a card above the button.
        "inset-x-3 sm:left-auto sm:right-5 sm:w-[420px]",
        !celebrating && "top-[calc(0.75rem+env(safe-area-inset-top))] sm:top-auto",
        "sm:max-h-[min(80vh,calc(100dvh-var(--panel-bottom)-1rem))]",
      )}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-border py-2.5 pl-5 pr-2.5">
        <h2 id={titleId} className="text-base font-semibold">
          {t("onboarding.title")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("onboarding.close")}
          className="flex size-10 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {celebrating && data ? (
        <Success hotelReady={data.status === "finished"} onClose={onClose} t={t} />
      ) : data ? (
        <Checklist
          data={data}
          notice={
            loadFailed && (
              <p role="alert" className="text-sm text-amber-800">
                {t("onboarding.staleError")} {retry}
              </p>
            )
          }
          onGo={onGo}
          onDismissed={onDismissed}
          t={t}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted-foreground">
          {loadFailed && !loading ? (
            <p role="alert">
              {t("onboarding.loadError")} {retry}
            </p>
          ) : (
            <p role="status" className="flex items-center gap-2">
              <Spinner /> {t("onboarding.loading")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Checklist({
  data,
  notice,
  onGo,
  onDismissed,
  t,
}: {
  data: Onboarding;
  notice: ReactNode;
  onGo: (step: OnboardingStep) => void;
  onDismissed: () => void;
  t: Translate;
}) {
  const { steps, progress } = data;
  // Until someone picks a step, show the first one left to do.
  const [picked, setPicked] = useState<string | null | undefined>();
  const openId =
    picked === undefined
      ? (steps.find((s) => s.status === "todo")?.id ?? null)
      : picked;
  const progressText = t("onboarding.progress", {
    done: progress.completed,
    total: progress.total,
  });
  const showHide = data.canManage && data.status === "active";

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 pt-4">
        <h3 className="text-lg font-semibold leading-snug">
          {t("onboarding.introTitle")}
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("onboarding.introBody")}
        </p>

        <div className="mt-4 flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium">{progressText}</span>
          {progress.minutesLeft > 0 && (
            <span className="text-muted-foreground">
              {t("onboarding.minutesLeft", { minutes: progress.minutesLeft })}
            </span>
          )}
        </div>
        <div
          role="progressbar"
          aria-label={t("onboarding.title")}
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.completed}
          aria-valuetext={progressText}
          className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
        >
          <div
            className="h-full rounded-full bg-blue-600 transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${(progress.completed / progress.total) * 100}%` }}
          />
        </div>
        {notice && <div className="mt-3">{notice}</div>}

        <ol className="mt-4 space-y-2">
          {steps.map((step, i) => (
            <StepCard
              key={step.id}
              step={step}
              number={i + 1}
              open={step.id === openId}
              canSkip={step.optional && data.canManage}
              onToggle={() => setPicked(step.id === openId ? null : step.id)}
              // Move on to the next step left, as completing one does.
              onSkipped={() => setPicked(undefined)}
              onGo={() => onGo(step)}
              t={t}
            />
          ))}
        </ol>
      </div>

      {(HELP_URL || showHide) && (
        <Footer showHide={showHide} onDismissed={onDismissed} t={t} />
      )}
    </>
  );
}

// "Click **Add room**." → the name in bold. The screens are in English, so
// it's marked as such for when this text isn't.
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((part, i) =>
        i % 2 ? (
          <strong key={i} lang="en" className="font-semibold text-foreground">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

function StepCard({
  step,
  number,
  open,
  canSkip,
  onToggle,
  onSkipped,
  onGo,
  t,
}: {
  step: OnboardingStep;
  number: number;
  open: boolean;
  canSkip: boolean;
  onToggle: () => void;
  onSkipped: () => void;
  onGo: () => void;
  t: Translate;
}) {
  const skip = useSkipStep();
  const id = useId();
  const done = step.status === "done";
  const complete = step.status !== "todo";
  const instructions = [1, 2, 3, 4]
    .map((n) => `${step.i18nKey}.do${n}`)
    .filter(isMessageKey)
    .map((key) => t(key));
  const tag =
    step.status === "skipped"
      ? t("onboarding.skipped")
      : step.optional && !done
        ? t("onboarding.optional")
        : null;

  return (
    <li
      data-step={step.id}
      className={cn(
        "rounded-2xl border",
        complete ? "border-transparent bg-muted" : "border-border bg-card",
      )}
    >
      <button
        type="button"
        id={`${id}-head`}
        aria-expanded={open}
        aria-controls={open ? `${id}-body` : undefined}
        onClick={onToggle}
        className="flex min-h-[3.25rem] w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
            done
              ? "bg-emerald-700 text-white"
              : complete
                ? "bg-slate-300 text-slate-700"
                : open
                  ? "bg-primary text-primary-foreground"
                  : "bg-slate-200 text-foreground",
          )}
        >
          {complete ? (
            <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          ) : (
            number
          )}
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium leading-snug">
          {stepText(t, step, "title")}
          {done && <span className="sr-only"> ({t("onboarding.done")})</span>}
          {tag && (
            <span className="block text-xs font-normal text-muted-foreground">
              {tag}
            </span>
          )}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div
          id={`${id}-body`}
          role="region"
          aria-labelledby={`${id}-head`}
          className="pb-4 pl-[3.25rem] pr-4 text-sm"
        >
          <p>{stepText(t, step, "body")}</p>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-muted-foreground marker:text-slate-400">
            {instructions.map((text) => (
              <li key={text}>
                <Rich text={text} />
              </li>
            ))}
          </ul>
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={complete ? "outline" : "default"}
              onClick={onGo}
            >
              {stepText(t, step, "cta")}
            </Button>
            {canSkip && !done && (
              <Button
                type="button"
                variant="ghost"
                disabled={skip.isPending}
                onClick={() =>
                  skip.mutate(
                    { id: step.id, skipped: !complete },
                    { onSuccess: onSkipped },
                  )
                }
              >
                {t(complete ? "onboarding.unskip" : "onboarding.skip")}
              </Button>
            )}
          </div>
          {skip.isError && (
            <p role="alert" className="mt-2 text-destructive">
              {t("onboarding.saveError")}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function Footer({
  showHide,
  onDismissed,
  t,
}: {
  showHide: boolean;
  onDismissed: () => void;
  t: Translate;
}) {
  const dismiss = useDismissOnboarding();
  const [confirming, setConfirming] = useState(false);
  const link =
    "rounded-md py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  if (confirming) {
    return (
      <div className="shrink-0 border-t border-border px-5 py-3 text-sm">
        <p>{t("onboarding.hideConfirm")}</p>
        {dismiss.isError && (
          <p role="alert" className="mt-1.5 text-destructive">
            {t("onboarding.saveError")}
          </p>
        )}
        <div className="mt-2.5 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setConfirming(false)}
          >
            {t("onboarding.cancel")}
          </Button>
          <Button
            type="button"
            size="sm"
            autoFocus
            disabled={dismiss.isPending}
            onClick={() => dismiss.mutate(true, { onSuccess: onDismissed })}
          >
            {t("onboarding.hideYes")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-2.5">
      {HELP_URL && (
        <a
          href={HELP_URL}
          target="_blank"
          rel="noreferrer"
          className={cn(link, "font-medium text-blue-700 hover:underline")}
        >
          {t("onboarding.help")}
        </a>
      )}
      {showHide && (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className={cn(
            link,
            "ml-auto text-muted-foreground hover:text-foreground",
          )}
        >
          {t("onboarding.hide")}
        </button>
      )}
    </div>
  );
}

function Success({
  hotelReady,
  onClose,
  t,
}: {
  hotelReady: boolean;
  onClose: () => void;
  t: Translate;
}) {
  const me = useMe();
  const [copy, setCopy] = useState<"copy" | "copied" | "copyError">("copy");
  const slug = me.data?.hotelSlug;
  const link = hotelReady && slug ? `${BOOKING_URL}/${slug}` : null;

  return (
    <div className="overflow-y-auto p-5">
      <div role="status">
        <span className="flex size-11 items-center justify-center rounded-full bg-emerald-700 text-white">
          <Check className="h-6 w-6" strokeWidth={2.5} aria-hidden />
        </span>
        <h3 className="mt-3 text-lg font-semibold">
          {t("onboarding.successTitle")}
        </h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t(hotelReady ? "onboarding.successHotel" : "onboarding.successYou")}
        </p>
      </div>
      {link && (
        <div className="mt-4 rounded-2xl bg-muted p-3 text-sm">
          <p className="font-medium">{t("onboarding.successLink")}</p>
          <p className="mt-0.5 break-all text-muted-foreground">{link}</p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                navigator.clipboard
                  .writeText(link)
                  .then(() => setCopy("copied"))
                  .catch(() => setCopy("copyError"));
              }}
            >
              <Copy className="h-4 w-4" aria-hidden />
              {t(`onboarding.${copy}`)}
            </Button>
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ExternalLink className="h-4 w-4" aria-hidden />
              {t("onboarding.openLink")}
            </a>
          </div>
        </div>
      )}
      <Button type="button" className="mt-4 w-full" onClick={onClose}>
        {t("onboarding.finish")}
      </Button>
    </div>
  );
}
