import { useState } from "react";

const KEY = "alojaneo.cookie-notice";

// A light, informational cookie notice. We use only essential storage + cookieless
// analytics, so this is a notice (dismissible), not a consent gate.
export function CookieNotice() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  if (dismissed) return null;
  return (
    <div className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-2xl rounded-2xl border border-ink/10 bg-paper p-4 shadow-xl sm:flex sm:items-center sm:gap-4">
      <p className="text-sm text-slate">
        We use only essential cookies and privacy-first, cookieless analytics. See
        our{" "}
        <a
          href="/cookies"
          className="font-medium text-ink underline underline-offset-2"
        >
          Cookie Policy
        </a>
        .
      </p>
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem(KEY, "1");
          } catch {
            /* ignore */
          }
          setDismissed(true);
        }}
        className="mt-3 w-full shrink-0 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper transition-opacity hover:opacity-90 sm:mt-0 sm:w-auto"
      >
        Got it
      </button>
    </div>
  );
}
