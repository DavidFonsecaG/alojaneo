import { Link, NavLink, Outlet } from "react-router-dom";
import { Activity, Building2, LogOut, Settings } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Button } from "./ui";

const NAV = [
  { to: "/", end: true, label: "Hotels", icon: Building2 },
  { to: "/activity", end: false, label: "Activity", icon: Activity },
  { to: "/settings", end: false, label: "Settings", icon: Settings },
] as const;

// Desktop/tablet: pill links in the header.
const topNavClass = ({ isActive }: { isActive: boolean }) =>
  "rounded-full px-3 py-1.5 text-sm font-medium transition-colors " +
  (isActive
    ? "bg-accent text-foreground"
    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground");

export function Layout() {
  const { logout } = useAuth();
  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-card/85 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <img
              src="/alojaneo-icon.svg"
              alt=""
              className="size-8 shrink-0 rounded-lg"
            />
            <div className="min-w-0 leading-tight">
              <div className="truncate font-brand text-base font-extrabold tracking-[-0.02em] text-[#15233F]">
                Alojaneo
              </div>
              <div className="truncate text-xs text-muted-foreground">
                Platform admin
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={topNavClass}>
                {n.label}
              </NavLink>
            ))}
          </nav>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={logout}
            className="shrink-0"
            aria-label="Log out"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Log out</span>
          </Button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-28 sm:pb-8">
        <Outlet />
      </main>

      {/* Mobile: bottom tab bar — thumb-reachable, large targets, safe-area aware. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden">
        <div className="mx-auto grid max-w-5xl grid-cols-3">
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className="flex min-h-[60px] flex-col items-center justify-center gap-1 pt-1.5 text-[11px] font-medium"
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={
                        "flex h-7 w-14 items-center justify-center rounded-full transition-colors " +
                        (isActive
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground")
                      }
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span
                      className={
                        isActive ? "text-foreground" : "text-muted-foreground"
                      }
                    >
                      {n.label}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
