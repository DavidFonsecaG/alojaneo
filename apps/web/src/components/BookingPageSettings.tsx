import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { BedDouble, ExternalLink, Trash2, Upload } from "lucide-react";
import { CopyButton, SaveBar, SettingsSection } from "./SettingsParts";
import { LoadError } from "./States";
import { Button, buttonVariants } from "./ui/button";
import { Field } from "./ui/field";
import { Input } from "./ui/input";
import { CenteredSpinner } from "./ui/spinner";
import { useHotelProfile, useUpdateHotelProfile } from "../lib/setup";
import { cn } from "../lib/utils";

const BOOKING_URL =
  import.meta.env.VITE_BOOKING_URL || "http://localhost:5174";

// The booking page's own color until a hotel picks one.
const DEFAULT_ACCENT = "#171717";
const DEFAULT_POSITION = 50;
const MAX_BANNER_BYTES = 4 * 1024 * 1024;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Same rule as the booking page (apps/booking/src/lib/color.ts).
function textOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const luminance =
    (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return luminance > 0.6 ? "#171717" : "#ffffff";
}

// What guests see when they book online: the name, banner and color, the link
// to share, and the code that puts it on the hotel's own website.
export function BookingPageSettings({
  onDirtyChange,
}: {
  onDirtyChange: (dirty: boolean) => void;
}) {
  const profile = useHotelProfile();
  const update = useUpdateHotelProfile();
  const fileInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [position, setPosition] = useState(DEFAULT_POSITION);
  const [accent, setAccent] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);

  const p = profile.data;
  function reset() {
    if (!p) return;
    setName(p.name ?? "");
    setBanner(p.banner_url);
    setPosition(p.banner_position ?? DEFAULT_POSITION);
    setAccent(p.accent_color ?? "");
    setFileError(null);
    setError(null);
  }
  // Fill the form once loaded, and again after a save.
  useEffect(reset, [
    p?.name,
    p?.banner_url,
    p?.banner_position,
    p?.accent_color,
  ]);

  const nameDirty = !!p && name.trim() !== (p.name ?? "");
  const bannerDirty = !!p && banner !== (p.banner_url ?? null);
  const positionDirty =
    !!p && position !== (p.banner_position ?? DEFAULT_POSITION);
  const accentDirty = !!p && (accent || null) !== (p.accent_color ?? null);
  const dirty = nameDirty || bannerDirty || positionDirty || accentDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow picking the same file again
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setFileError("That file isn't an image.");
    } else if (file.size > MAX_BANNER_BYTES) {
      setFileError("That image is over 4 MB. Choose a smaller one.");
    } else {
      try {
        setBanner(await fileToDataUrl(file));
        setFileError(null);
      } catch {
        setFileError("Couldn't read that image. Try another one.");
      }
    }
  }

  function save() {
    if (!name.trim()) {
      setError("Enter your hotel's name.");
      return;
    }
    setError(null);
    update.mutate(
      {
        ...(nameDirty ? { name: name.trim() } : {}),
        ...(bannerDirty ? { bannerUrl: banner ?? "" } : {}), // "" removes it
        ...(positionDirty ? { bannerPosition: position } : {}),
        ...(accentDirty ? { accentColor: accent } : {}), // "" = default
      },
      {
        onSuccess: () => setSaved(Date.now()),
        onError: (e) => setError(`Couldn't save: ${e.message}`),
      },
    );
  }

  if (profile.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <CenteredSpinner label="Loading your booking page…" />
      </div>
    );
  }
  if (!p) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadError
          title="Couldn't load your booking page"
          body="Check your connection and try again."
          onRetry={() => void profile.refetch()}
          retrying={profile.isFetching}
        />
      </div>
    );
  }

  const color = accent || DEFAULT_ACCENT;
  const link = `${BOOKING_URL}/${p.slug}`;

  return (
    <>
      <div className="setup-button-space min-h-0 flex-1 overflow-y-auto">
        <SettingsSection
          title="Your link"
          description="Share it with guests so they can book directly with you."
        >
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 max-w-full flex-1 basis-56 truncate rounded-lg bg-muted px-3 py-2 text-sm">
              {link}
            </code>
            <CopyButton text={link} label="Copy booking page link" />
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ExternalLink className="h-4 w-4" />
              Open
            </a>
          </div>
        </SettingsSection>

        <SettingsSection
          title="Name and look"
          description="The top of your booking page. Changing the name doesn't change your link."
        >
          <Preview
            name={name.trim()}
            banner={banner}
            position={position}
            color={color}
          />

          <Field label="Hotel name" htmlFor="hotelName">
            <Input
              id="hotelName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Hotel Miramar"
            />
          </Field>

          <div className="space-y-2">
            <div className="text-sm font-medium">Banner photo</div>
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInput}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => void pickFile(e)}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-onboarding="banner-photo"
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="h-4 w-4" />
                {banner ? "Replace photo" : "Upload photo"}
              </Button>
              {banner && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setBanner(null)}
                >
                  <Trash2 className="h-4 w-4" />
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              A wide photo works best, about 1600 × 500. Up to 4 MB.
            </p>
            {fileError && (
              <p role="alert" className="text-sm text-destructive">
                {fileError}
              </p>
            )}
            {banner && (
              <label className="block space-y-1.5 pt-1 text-sm">
                <span>Move the photo up or down</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={position}
                  onChange={(e) => setPosition(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </label>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="accent" className="text-sm font-medium">
              Color
            </label>
            <div className="flex items-center gap-3">
              <input
                id="accent"
                type="color"
                value={color}
                onChange={(e) => setAccent(e.target.value)}
                className="h-10 w-14 cursor-pointer rounded-lg border border-border bg-card p-1"
              />
              {accent ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setAccent("")}
                >
                  Use the default color
                </Button>
              ) : (
                <span className="text-sm text-muted-foreground">
                  Default color
                </span>
              )}
            </div>
          </div>
        </SettingsSection>

        <EmbedSection slug={p.slug} accent={p.accent_color} />
      </div>

      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        saved={saved}
        error={error}
        onSave={save}
        onDiscard={reset}
      />
    </>
  );
}

// The top of the booking page, drawn with what's in the form right now.
function Preview({
  name,
  banner,
  position,
  color,
}: {
  name: string;
  banner: string | null;
  position: number;
  color: string;
}) {
  const on = textOn(color);
  return (
    <div
      role="img"
      aria-label="Preview of your booking page"
      className="overflow-hidden rounded-2xl border border-border bg-background"
    >
      <div
        className="flex items-center gap-2 px-4 py-3"
        style={{ backgroundColor: color, color: on }}
      >
        <BedDouble className="h-5 w-5 shrink-0" />
        <span className="truncate text-sm font-semibold">
          {name || "Your hotel's name"}
        </span>
      </div>
      {banner && (
        <img
          src={banner}
          alt=""
          style={{ objectPosition: `center ${position}%` }}
          className="h-36 w-full object-cover"
        />
      )}
      <div className={cn("px-4 pb-4", banner ? "relative -mt-6" : "pt-4")}>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-card p-3 text-xs text-muted-foreground shadow-panel">
          <span>Check-in, check-out, guests</span>
          <span
            className="shrink-0 rounded-lg px-3 py-1.5 font-medium"
            style={{ backgroundColor: color, color: on }}
          >
            Search
          </span>
        </div>
      </div>
    </div>
  );
}

// Copy-paste snippet for the embed loader (apps/booking/public/embed.js).
function EmbedSection({
  slug,
  accent,
}: {
  slug: string;
  accent: string | null;
}) {
  const [mode, setMode] = useState<"inline" | "button">("inline");

  const snippet = useMemo(() => {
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

  return (
    <SettingsSection
      title="Add it to your website"
      description={
        <>
          Paste this code where you want guests to book.{" "}
          <a
            href={`${BOOKING_URL}/embed-demo.html`}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-ring hover:underline"
          >
            See an example
          </a>
        </>
      }
    >
      <div
        role="group"
        aria-label="How it shows on your website"
        className="flex w-fit rounded-lg bg-muted p-0.5 text-sm"
      >
        {(["inline", "button"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cn(
              "rounded-md px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              mode === m
                ? "bg-card font-medium text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {m === "inline" ? "Inside the page" : "“Book now” button"}
          </button>
        ))}
      </div>
      <pre className="overflow-x-auto rounded-xl bg-primary px-4 py-3.5 text-xs leading-relaxed text-primary-foreground/90">
        <code>{snippet}</code>
      </pre>
      <CopyButton text={snippet} label="Copy website code" />
    </SettingsSection>
  );
}
