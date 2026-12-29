import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  ImageIcon,
  Palette,
  Trash2,
  Upload,
} from "lucide-react";
import { PageHeader } from "../components/Layout";
import { Button } from "../components/ui/button";
import { Input, Label } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Spinner } from "../components/ui/spinner";
import { cn } from "../lib/utils";
import { useAuth } from "../lib/auth";
import { useHotelProfile, useUpdateHotelProfile } from "../lib/setup";
import { DepositSettings } from "../components/DepositSettings";
import { PaymentSettings } from "../components/PaymentSettings";
import { UsersSettings } from "../components/UsersSettings";
import { RoomsSetup } from "./RoomsPage";
import { RatePlansSetup } from "./RatePlansPage";

const BOOKING_URL =
  import.meta.env.VITE_BOOKING_URL || "http://localhost:5174";

// Default accent shown in the picker before a hotel has chosen one (matches the
// engine's default ink primary).
const DEFAULT_ACCENT = "#171717";
const DEFAULT_POSITION = 50;
const MAX_BANNER_BYTES = 4 * 1024 * 1024;

type TabId =
  | "booking"
  | "deposits"
  | "payments"
  | "rooms"
  | "rates"
  | "users";

const TABS: { id: TabId; label: string }[] = [
  { id: "booking", label: "Booking engine" },
  { id: "deposits", label: "Deposits" },
  { id: "payments", label: "Payments" },
  { id: "rooms", label: "Rooms" },
  { id: "rates", label: "Rate plans" },
  { id: "users", label: "Users" },
];

// Tabs whose content manages its own full-height internal scroll (sticky
// header, scrolling rows). Other tabs are forms that scroll as a whole.
const SCROLL_TABS = new Set<TabId>(["rooms", "rates"]);

// The active tab lives in the URL hash (e.g. /settings#rates) so it's
// deep-linkable and shareable. Unknown/empty hashes fall back to the first tab.
const TAB_IDS = TABS.map((t) => t.id as string);
function tabFromHash(hash: string): TabId {
  const h = hash.replace(/^#/, "");
  return (TAB_IDS.includes(h) ? h : "booking") as TabId;
}

// Property configuration, admin-only. Room/room-type setup lives here so the
// Rooms nav page can stay a pure operations board. The API also enforces the
// admin/manage gate, so this is defence in depth, not the only check.
export function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const location = useLocation();
  const navigate = useNavigate();
  const tab = tabFromHash(location.hash);
  const selectTab = (id: TabId) =>
    navigate({ hash: id }, { replace: true });

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader title="Settings" description="Property configuration" />

      {isAdmin ? (
        <>
          <div className="border-b border-border">
            {/* Scrolls horizontally on small screens so all six tabs stay
                reachable without wrapping or clipping. Scrollbar hidden for a
                clean tab strip. */}
            <nav className="-mb-px flex gap-1 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => selectTab(t.id)}
                  className={cn(
                    "relative shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-medium transition-colors",
                    tab === t.id
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  {tab === t.id && (
                    <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-primary" />
                  )}
                </button>
              ))}
            </nav>
          </div>

          <div
            className={cn(
              "min-h-0 flex-1",
              SCROLL_TABS.has(tab) ? "flex flex-col" : "overflow-y-auto",
            )}
          >
            {tab === "booking" && (
              <div className="space-y-4">
                <BrandingSettings />
                <EmbedSettings />
              </div>
            )}
            {tab === "deposits" && <DepositSettings />}
            {tab === "payments" && <PaymentSettings />}
            {tab === "rooms" && <RoomsSetup />}
            {tab === "rates" && <RatePlansSetup />}
            {tab === "users" && <UsersSettings />}
          </div>
        </>
      ) : (
        <p className="rounded-3xl bg-card p-6 text-sm text-muted-foreground shadow-panel">
          You need admin access to change property settings.
        </p>
      )}
    </div>
  );
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Booking-engine branding: the banner image guests see (with an adjustable
// vertical focal point) and the accent color applied to the engine's buttons
// and links.
function BrandingSettings() {
  const profile = useHotelProfile();
  const update = useUpdateHotelProfile();
  const fileInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [position, setPosition] = useState<number>(DEFAULT_POSITION);
  const [accent, setAccent] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  // Seed local state from the loaded profile (and re-sync after a save).
  const p = profile.data;
  useEffect(() => {
    if (!p) return;
    setName(p.name ?? "");
    setBanner(p.banner_url);
    setPosition(p.banner_position ?? DEFAULT_POSITION);
    setAccent(p.accent_color ?? "");
  }, [p?.name, p?.banner_url, p?.banner_position, p?.accent_color]);

  const nameDirty = !!p && name.trim() !== (p.name ?? "");
  const nameValid = name.trim().length > 0;
  const bannerDirty = !!p && banner !== (p.banner_url ?? null);
  const positionDirty = !!p && position !== (p.banner_position ?? DEFAULT_POSITION);
  const accentDirty = !!p && (accent || null) !== (p.accent_color ?? null);
  const dirty = nameDirty || bannerDirty || positionDirty || accentDirty;

  async function onPickFile(e: FormEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }
    if (file.size > MAX_BANNER_BYTES) {
      setError("Image must be under 4 MB.");
      return;
    }
    setError(null);
    setBanner(await fileToDataUrl(file));
    // Allow re-selecting the same file later.
    if (fileInput.current) fileInput.current.value = "";
  }

  function save() {
    const input: {
      name?: string;
      bannerUrl?: string;
      bannerPosition?: number;
      accentColor?: string;
    } = {};
    if (nameDirty && nameValid) input.name = name.trim();
    if (bannerDirty) input.bannerUrl = banner ?? ""; // "" clears
    if (positionDirty) input.bannerPosition = position;
    if (accentDirty) input.accentColor = accent || ""; // "" resets to default
    update.mutate(input, {
      onError: () => setError("Couldn't save changes. Please try again."),
      onSuccess: () => setError(null),
    });
  }

  function reset() {
    if (!p) return;
    setName(p.name ?? "");
    setBanner(p.banner_url);
    setPosition(p.banner_position ?? DEFAULT_POSITION);
    setAccent(p.accent_color ?? "");
    setError(null);
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base">Booking engine</CardTitle>
        </div>
        {p?.slug && (
          <a
            href={`${BOOKING_URL}/${p.slug}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ring hover:underline"
          >
            View booking page
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </CardHeader>

      <CardContent className="space-y-6">
        {profile.isLoading ? (
          <Spinner />
        ) : (
          <>
            {/* Hotel name — the title guests see on the booking page */}
            <div className="space-y-1.5">
              <Label htmlFor="hotelName">Hotel name</Label>
              <Input
                id="hotelName"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Hotel Miramar"
                className="max-w-sm"
              />
              <p className="text-xs text-muted-foreground">
                Shown to guests across your booking page.
                {p?.slug && (
                  <>
                    {" "}
                    Your booking link{" "}
                    <span className="font-medium text-foreground">
                      …/{p.slug}
                    </span>{" "}
                    doesn't change.
                  </>
                )}
              </p>
            </div>

            {/* Banner */}
            <div className="space-y-2">
              <div className="text-sm font-medium">Banner image</div>
              <p className="text-xs text-muted-foreground">
                Shown across the top of your booking page. Wide images work best
                (about 1600×500). Max 4 MB.
              </p>

              <div className="mt-2 overflow-hidden rounded-2xl border border-border bg-muted">
                {banner ? (
                  <img
                    src={banner}
                    alt="Banner preview"
                    style={{ objectPosition: `center ${position}%` }}
                    className="h-40 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-40 w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                    <ImageIcon className="h-6 w-6" />
                    <span className="text-xs">No banner yet</span>
                  </div>
                )}
              </div>

              {/* Vertical focal point — only meaningful with a banner set. */}
              {banner && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      Vertical position
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {position}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={position}
                    onChange={(e) => setPosition(Number(e.target.value))}
                    aria-label="Banner vertical position"
                    className="w-full accent-primary"
                  />
                  <p className="text-xs text-muted-foreground">
                    Drag to choose which part of the image shows when it's
                    cropped to the banner.
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  ref={fileInput}
                  type="file"
                  accept="image/*"
                  onChange={onPickFile}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInput.current?.click()}
                >
                  <Upload className="h-4 w-4" />
                  {banner ? "Replace" : "Upload"}
                </Button>
                {banner && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setBanner(null)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                    Remove
                  </Button>
                )}
              </div>
            </div>

            {/* Accent color */}
            <div className="space-y-2">
              <div className="text-sm font-medium">Accent color</div>
              <p className="text-xs text-muted-foreground">
                Applied to the booking page's header, buttons and links.
              </p>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  aria-label="Accent color"
                  value={accent || DEFAULT_ACCENT}
                  onChange={(e) => setAccent(e.target.value)}
                  className="h-10 w-14 cursor-pointer rounded-lg border border-border bg-card p-1"
                />
                <span className="font-mono text-sm text-muted-foreground">
                  {accent || `${DEFAULT_ACCENT} (default)`}
                </span>
                {accent && (
                  <button
                    type="button"
                    onClick={() => setAccent("")}
                    className="text-xs text-muted-foreground hover:text-foreground"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            {dirty && (
              <div className="flex justify-end gap-2 border-t border-border pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={reset}
                  disabled={update.isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={save}
                  disabled={update.isPending || !nameValid}
                >
                  {update.isPending && <Spinner />}
                  Save changes
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// Copy-paste snippet that puts the booking engine on the hotel's own site, via
// the embed loader (apps/booking/public/embed.js). Inline drops the engine into
// the page; button opens it in a pop-up.
function EmbedSettings() {
  const profile = useHotelProfile();
  const slug = profile.data?.slug;
  const accent = profile.data?.accent_color;
  const [mode, setMode] = useState<"inline" | "button">("inline");
  const [copied, setCopied] = useState(false);

  const snippet = useMemo(() => {
    if (!slug) return "";
    const lines = [
      `<script src="${BOOKING_URL}/embed.js"`,
      `        data-hotel="${slug}"`,
      `        data-mode="${mode}"`,
    ];
    if (mode === "button") {
      lines.push(`        data-button-text="Book now"`);
      if (accent) lines.push(`        data-button-color="${accent}"`);
    }
    return lines.join("\n") + "></script>";
  }, [slug, mode, accent]);

  function copy() {
    navigator.clipboard
      .writeText(snippet)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {});
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Code2 className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base">Embed on your website</CardTitle>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Add the booking engine to your own site with one line — paste it where
          you want it to appear. No developer needed beyond editing your page.
        </p>

        {/* Mode toggle */}
        <div className="flex w-fit rounded-lg bg-muted p-0.5 text-sm">
          {(["inline", "button"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "rounded-md px-3 py-1 transition-colors",
                mode === m
                  ? "bg-card font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "inline" ? "Inline" : "Pop-up button"}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "inline"
            ? "The engine appears directly in your page and resizes to fit its content."
            : "Shows a “Book now” button that opens the engine in a pop-up over your page."}
        </p>

        {/* Snippet */}
        {slug ? (
          <div className="relative">
            <pre className="overflow-x-auto rounded-xl bg-primary px-4 py-3.5 pr-24 text-xs leading-relaxed text-primary-foreground/90">
              <code>{snippet}</code>
            </pre>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="absolute right-2 top-2 bg-card"
              onClick={copy}
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        ) : (
          <Spinner />
        )}

        <a
          href={`${BOOKING_URL}/embed-demo.html`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ring hover:underline"
        >
          See a live example
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </CardContent>
    </Card>
  );
}
