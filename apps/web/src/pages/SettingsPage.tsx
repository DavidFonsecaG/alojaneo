import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/Layout";
import { BookingPageSettings } from "../components/BookingPageSettings";
import { PaymentSettings } from "../components/PaymentSettings";
import { RoomsSettings } from "../components/RoomsSettings";
import { UsersSettings } from "../components/UsersSettings";
import { useAuth } from "../lib/auth";
import { cn } from "../lib/utils";
import { RatePlansSetup } from "./RatePlansPage";

type TabId = "booking" | "rooms" | "rates" | "payments" | "users";

const TABS: { id: TabId; label: string }[] = [
  { id: "booking", label: "Booking page" },
  { id: "rooms", label: "Rooms" },
  { id: "rates", label: "Rates" },
  { id: "payments", label: "Payments" },
  { id: "users", label: "Team" },
];

// The open tab lives in the URL hash (e.g. /settings#rates) so it can be linked
// to. Deposits used to be a tab of its own; it's part of Payments now.
function tabFromHash(hash: string): TabId {
  const h = hash.replace(/^#/, "");
  if (h === "deposits") return "payments";
  return TABS.find((t) => t.id === h)?.id ?? "booking";
}

// Property configuration, admin-only. The API enforces the same rule.
export function SettingsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const tab = tabFromHash(location.hash);

  // The two forms stay mounted, so switching tabs never loses what was typed.
  const [bookingDirty, setBookingDirty] = useState(false);
  const [paymentsDirty, setPaymentsDirty] = useState(false);
  const unsaved: Partial<Record<TabId, boolean>> = {
    booking: bookingDirty,
    payments: paymentsDirty,
  };
  const anyUnsaved = bookingDirty || paymentsDirty;
  useEffect(() => {
    if (!anyUnsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyUnsaved]);

  const panel = (id: TabId) =>
    cn("min-h-0 flex-1 flex-col", tab === id ? "flex" : "hidden");

  return (
    // Header on the canvas; only the content inside the card scrolls.
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Settings"
        description="Your booking page, rooms, rates, payments and team"
      />

      {user?.role !== "admin" ? (
        <p className="rounded-3xl bg-card p-6 text-sm text-muted-foreground shadow-panel">
          Only admins can change these settings. Ask an admin at your hotel if
          something needs updating.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card shadow-panel">
          <nav
            aria-label="Settings"
            className="flex shrink-0 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-3"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-current={t.id === tab ? "page" : undefined}
                onClick={() => navigate({ hash: t.id }, { replace: true })}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-3 lg:py-4",
                  t.id === tab
                    ? "border-blue-600 text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                {unsaved[t.id] && (
                  <span className="text-xs font-normal text-amber-800">
                    Unsaved
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className={panel("booking")}>
            <BookingPageSettings onDirtyChange={setBookingDirty} />
          </div>
          <div className={panel("payments")}>
            <PaymentSettings onDirtyChange={setPaymentsDirty} />
          </div>
          {tab === "rooms" && <RoomsSettings />}
          {tab === "rates" && <RatePlansSetup />}
          {tab === "users" && <UsersSettings />}
        </div>
      )}
    </div>
  );
}
