import type { ReactNode } from "react";
import type { HotelInfo } from "../types";
import { cn } from "../lib/utils";

// Page frame. On its own link the page carries the hotel's look: its photo (or
// its accent color) with its name. Embedded on the hotel's own site, that site
// already provides all of this, so only the content is rendered.
export function Shell({
  hotel,
  embed,
  compact,
  children,
}: {
  hotel: HotelInfo | undefined;
  embed: boolean;
  // A slim header for the steps after choosing a room.
  compact?: boolean;
  children: ReactNode;
}) {
  if (embed) return <main className="px-1 py-4 sm:px-4">{children}</main>;

  const photo = !compact && hotel?.bannerUrl;
  return (
    <div className="flex min-h-dvh flex-col">
      <header
        className={cn(
          "relative flex shrink-0 items-end",
          photo ? "h-64 bg-neutral-800 text-white sm:h-96" : "bg-primary text-primary-foreground",
          !photo && !compact && "h-44 sm:h-52",
        )}
      >
        {photo && (
          <>
            <img
              src={photo}
              alt=""
              style={{ objectPosition: `center ${hotel.bannerPosition}%` }}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
          </>
        )}
        <div
          className={cn(
            "relative mx-auto w-full max-w-6xl px-4 sm:px-6",
            compact ? "py-4" : "pb-16 sm:pb-20",
          )}
        >
          {compact ? (
            <p className="truncate text-base font-semibold">{hotel?.name}</p>
          ) : (
            <h1 className="line-clamp-2 break-words pb-1 text-3xl font-semibold tracking-tight sm:text-5xl sm:leading-[1.1]">
              {hotel?.name ?? "Book your stay"}
            </h1>
          )}
        </div>
      </header>

      <main
        className={cn(
          "relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 pb-12 sm:px-6",
          compact ? "pt-6 sm:pt-8" : "-mt-10",
        )}
      >
        {children}
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 pb-8 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          Powered by
          <img src="/alojaneo-icon.svg" alt="" className="size-4 rounded" />
          <span className="font-brand font-extrabold tracking-[-0.02em] text-foreground">
            Alojaneo
          </span>
        </span>
        <a
          href="https://alojaneo.com/privacy"
          target="_blank"
          rel="noreferrer"
          className="py-2 hover:text-foreground"
        >
          Privacy
        </a>
        <a
          href="https://alojaneo.com/terms"
          target="_blank"
          rel="noreferrer"
          className="py-2 hover:text-foreground"
        >
          Terms
        </a>
      </footer>
    </div>
  );
}

// A centered message in place of the page: hotel not found, no connection.
export function Message({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-md rounded-3xl bg-card p-8 text-center shadow-panel">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {children && (
        <div className="mt-1.5 text-sm text-muted-foreground">{children}</div>
      )}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
