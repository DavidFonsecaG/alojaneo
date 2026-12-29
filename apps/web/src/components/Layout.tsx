import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  CalendarDays,
  BedDouble,
  Users,
  Sparkles,
  CreditCard,
  Settings,
  ClipboardList,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/utils";
import { AccountMenu, NotificationsBell } from "./SidebarAccount";
import { AnnouncementBanner } from "./AnnouncementBanner";
import { onOpenOnboarding } from "../lib/onboarding";
import { OnboardingBoundary } from "./onboarding/OnboardingBoundary";

const OnboardingWidget = lazy(() => import("./onboarding/OnboardingWidget"));

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  enabled: boolean;
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, enabled: true },
  { to: "/timeline", label: "Calendar", icon: CalendarDays, enabled: true },
  { to: "/reservations", label: "Reservations", icon: ClipboardList, enabled: true },
  { to: "/rooms", label: "Rooms", icon: BedDouble, enabled: true },
  { to: "/guests", label: "Guests", icon: Users, enabled: true },
  { to: "/payments", label: "Payments", icon: CreditCard, enabled: true },
  { to: "/housekeeping", label: "Housekeeping", icon: Sparkles, enabled: true },
  { to: "/settings", label: "Settings", icon: Settings, enabled: true, adminOnly: true },
];

// The top bar is the page header: each page's <PageHeader> portals its title
// (and action buttons) into this slot, so the title sits on the same row as the
// notifications bell instead of being repeated as a large heading in the body.
const PageBarContext = createContext<HTMLElement | null>(null);

// Tracks a CSS media query in JS — only for the few places where layout
// *structure* (not just styling) depends on the breakpoint, e.g. whether the
// sidebar is a persistent rail or a drawer.
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const on = () => setMatches(mql.matches);
    on();
    mql.addEventListener("change", on);
    return () => mql.removeEventListener("change", on);
  }, [query]);
  return matches;
}

export function Layout() {
  const { user } = useAuth();
  const location = useLocation();
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem("alojaneo.sidebar") === "collapsed",
  );
  const toggleSidebar = () =>
    setCollapsed((c) => {
      const next = !c;
      localStorage.setItem("alojaneo.sidebar", next ? "collapsed" : "expanded");
      return next;
    });

  // Off-canvas drawer on phones/tablets.
  const [mobileOpen, setMobileOpen] = useState(false);
  // Close it on navigation and when the viewport grows to desktop.
  useEffect(() => setMobileOpen(false), [location.pathname]);
  // The setup guide opens from the account menu inside this drawer.
  useEffect(() => onOpenOnboarding(() => setMobileOpen(false)), []);
  useEffect(() => {
    if (isDesktop) setMobileOpen(false);
  }, [isDesktop]);
  // Escape to close + lock the page behind the open drawer.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  // The icon-only collapse is a desktop affordance; the mobile drawer always
  // shows full-width labels.
  const compact = isDesktop && collapsed;
  const navFiltered = NAV.filter(
    (item) => !item.adminOnly || user?.role === "admin",
  );

  return (
    // Everything floats as cards on a single soft-gray canvas. 100dvh (not vh)
    // so the shell tracks the mobile URL bar instead of overflowing under it.
    <div className="flex h-[100dvh] bg-[#f1f3f6]">
      {/* Backdrop for the mobile drawer. */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-primary/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "flex shrink-0 flex-col overflow-hidden bg-[#f1f3f6] pt-[env(safe-area-inset-top)]",
          // Mobile: fixed off-canvas drawer that slides in.
          "fixed inset-y-0 left-0 z-50 w-[17rem] max-w-[84vw] shadow-2xl transition-transform duration-300 ease-in-out",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          // Desktop (lg+): static rail, width toggles, no drawer shadow.
          "lg:static lg:z-auto lg:max-w-none lg:translate-x-0 lg:shadow-none lg:transition-[width] lg:duration-200 lg:ease-in-out",
          compact ? "lg:w-16" : "lg:w-60",
        )}
      >
        {/* Brand — logo pinned left; wordmark fades out only when collapsed on
            desktop. A close button appears in the mobile drawer. */}
        <div className="flex h-16 items-center justify-between px-3">
          <Link
            to="/"
            aria-label="Alojaneo"
            className="flex items-center gap-2.5 overflow-hidden"
          >
            <img
              src="/alojaneo-icon.svg"
              alt=""
              className="size-10 shrink-0 rounded-xl"
            />
            <span
              className={cn(
                "whitespace-nowrap font-brand text-xl font-extrabold tracking-[-0.02em] text-[#15233F] transition-opacity duration-200",
                compact && "lg:opacity-0",
              )}
            >
              Alojaneo
            </span>
          </Link>
          <button
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
            className="-mr-1 flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Collapse/expand toggle — desktop only. */}
        <div className="hidden px-3 pb-1 lg:block">
          <button
            onClick={toggleSidebar}
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            title={compact ? "Expand sidebar" : "Collapse sidebar"}
            className="flex h-9 w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-primary"
          >
            {compact ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <PanelLeftClose className="h-4 w-4 shrink-0" />
            )}
            <span
              className={cn(
                "transition-opacity duration-200",
                compact && "lg:opacity-0",
              )}
            >
              Collapse
            </span>
          </button>
        </div>

        <nav className="flex-1 space-y-1.5 overflow-y-auto overscroll-contain p-3 pt-2">
          {navFiltered.map((item) => {
            const Icon = item.icon;
            const base =
              "flex h-11 items-center gap-3 overflow-hidden whitespace-nowrap rounded-xl px-3 text-sm font-medium transition-colors";
            const label = (
              <span
                className={cn(
                  "transition-opacity duration-200",
                  compact && "lg:opacity-0",
                )}
              >
                {item.label}
              </span>
            );
            if (!item.enabled) {
              return (
                <div
                  key={item.to}
                  className={cn(
                    base,
                    "cursor-not-allowed text-muted-foreground/50",
                  )}
                  title={compact ? `${item.label} (coming soon)` : "Coming soon"}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {label}
                </div>
              );
            }
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={compact ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    base,
                    isActive
                      ? "bg-card text-primary shadow"
                      : "text-muted-foreground hover:bg-neutral-200 hover:text-primary",
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <AccountMenu collapsed={compact} />
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top bar — a hamburger on mobile, the portalled page title, and the
            notifications bell. Padded past the notch on phones. */}
        <header className="flex min-h-[4.25rem] shrink-0 items-center gap-2.5 py-3 pl-3 pr-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:gap-3 lg:min-h-[4.75rem] lg:pl-6">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary shadow-panel transition-transform active:scale-95 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div
            ref={setBarSlot}
            className="flex min-w-0 flex-1 items-center justify-between gap-3 sm:gap-4"
          />
          <NotificationsBell />
        </header>
        <PageBarContext.Provider value={barSlot}>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pl-1 lg:pr-3">
            <AnnouncementBanner />
            <Outlet />
          </div>
        </PageBarContext.Provider>
      </main>

      <OnboardingBoundary>
        <Suspense fallback={null}>
          <OnboardingWidget />
        </Suspense>
      </OnboardingBoundary>
    </div>
  );
}

// Each page declares its header here; it renders into the top bar (see
// PageBarContext) rather than as a heading in the page body. The title scales
// down on small screens so it shares the row with the menu + bell cleanly.
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  const slot = useContext(PageBarContext);
  if (!slot) return null;
  return createPortal(
    <>
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl lg:text-3xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1 hidden truncate text-sm text-muted-foreground sm:block">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </>,
    slot,
  );
}
