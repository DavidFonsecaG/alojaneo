import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/utils";

// Room photos, one at a time, cropped to fill the frame the caller gives.
export function Gallery({
  photos,
  alt,
  className,
}: {
  photos: string[];
  alt: string;
  className?: string;
}) {
  const [active, setActive] = useState(0);
  const many = photos.length > 1;
  const go = (dir: number) =>
    setActive((i) => (i + dir + photos.length) % photos.length);

  const arrow =
    "nav-fade absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow-sm hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className={cn("group relative overflow-hidden bg-muted", className)}>
      <img
        src={photos[active]}
        alt={many ? `${alt}, photo ${active + 1} of ${photos.length}` : alt}
        className="absolute inset-0 h-full w-full object-cover"
      />
      {many && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={() => go(-1)}
            className={cn(arrow, "left-2")}
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={() => go(1)}
            className={cn(arrow, "right-2")}
          >
            <ChevronRight className="size-5" />
          </button>
          <span className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-xs tabular-nums text-white">
            {active + 1} / {photos.length}
          </span>
        </>
      )}
    </div>
  );
}
