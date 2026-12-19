import { useState } from "react";
import { Megaphone, X } from "lucide-react";
import { useAnnouncement } from "../lib/setup";

const KEY = "alojaneo.announcement.dismissed";

// Platform-wide notice set by the owner (admin console). Dismissible per message:
// the dismissed text is stored, so a *new* announcement re-appears.
export function AnnouncementBanner() {
  const q = useAnnouncement();
  const text = q.data?.announcement?.trim() || "";
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  });

  if (!text || dismissed === text) return null;

  return (
    <div className="mx-5 mt-1 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 whitespace-pre-wrap">{text}</p>
      <button
        type="button"
        aria-label="Dismiss announcement"
        className="shrink-0 rounded-md p-0.5 text-amber-700 transition-colors hover:bg-amber-100"
        onClick={() => {
          try {
            localStorage.setItem(KEY, text);
          } catch {
            /* ignore storage errors */
          }
          setDismissed(text);
        }}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
